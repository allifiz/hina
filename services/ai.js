const {
  nineRouterClient,
  NINEROUTER_AVAILABLE_MODELS,
  localClient,
  openRouterClient,
  qwenClient,
  LOCAL_AVAILABLE_MODELS,
  OPENROUTER_AVAILABLE_MODELS,
  QWEN_AVAILABLE_MODELS,
  QWEN_MODEL_SMART,
  QWEN_MODEL_FALLBACK,
  NINEROUTER_ADULT_MODELS,
  OPENROUTER_ADULT_MODELS,
} = require("../config");
const { extractTextContent, shouldSwitchModel, buildCompletionPayload } = require("../utils");

const modelCooldowns = new Map();

let providerState = {
  ninerouter: 0,
  local: 0,
  openrouter: 0,
  qwen: 0,
};

function isTextChatModel(model) {
  return model && !/(^|[-_])vl([-_]|$)|vision/i.test(String(model || ""));
}

function getProviderCandidates() {
  const providers = [];

  // 9Router first: route text chat to the already-tested local proxy.
  if (nineRouterClient && NINEROUTER_AVAILABLE_MODELS.length > 0) {
    providers.push({
      name: "ninerouter",
      label: "9Router",
      client: nineRouterClient,
      models: NINEROUTER_AVAILABLE_MODELS,
    });
  }

  // Local llama.cpp is the default route for normal text chat.
  if (localClient && LOCAL_AVAILABLE_MODELS.length > 0) {
    providers.push({
      name: "local",
      label: "Local Huihui",
      client: localClient,
      models: LOCAL_AVAILABLE_MODELS,
    });
  }

  if (openRouterClient && OPENROUTER_AVAILABLE_MODELS.length > 0) {
    providers.push({
      name: "openrouter",
      label: "OpenRouter",
      client: openRouterClient,
      models: OPENROUTER_AVAILABLE_MODELS,
    });
  }

  if (qwenClient && QWEN_AVAILABLE_MODELS.length > 0) {
    providers.push({
      name: "qwen",
      label: "Qwen",
      client: qwenClient,
      models: QWEN_AVAILABLE_MODELS,
    });
  }

  return providers;
}

function getPrimaryRouteLabel() {
  const providers = getProviderCandidates();
  if (providers.length === 0) return "tidak ada model aktif";
  const provider = providers[0];
  const model = provider.models[0]; // Always show the configured primary, not the last fallback.
  return `${provider.label} -> ${model}`;
}

function selectReasoningRoute(text, userIntent, userEmotion) {
  const msg = String(text || "")
    .toLowerCase()
    .trim();

  // Web RAG runs before generation, so live-info questions can also use 9Router.
  if (nineRouterClient) return "ninerouter";

  const longText = msg.length > 350;
  const emotionalHeavy = ["sedih", "capek", "cemas", "kesepian", "marah"].includes(userEmotion);
  const asksDeepAdvice = /aku harus gimana|baiknya gimana|pilih mana|saran serius|nasihat|langkah demi langkah/.test(msg);

  // Live info still prefers a cloud model because the request may depend on fresh RAG context.
  // If cloud providers are unavailable, the normal fallback chain can still use local.
  if (userIntent === "live_info" && openRouterClient) return "openrouter";

  // Normal conversations are intentionally local-first.
  if (localClient) {
    if (userIntent === "short_reply") return "local";
    if (userIntent === "ngobrol") return "local";
    if (userIntent === "bertanya") return "local";
    if (userIntent === "minta_bantuan") return "local";
    if (userIntent === "set_reminder") return "local";
    if (userIntent === "curhat" && !longText && !emotionalHeavy && !asksDeepAdvice) return "local";
  }

  if (qwenClient && (longText || emotionalHeavy || asksDeepAdvice || userIntent === "curhat")) {
    return "qwen";
  }

  if (openRouterClient) return "openrouter";
  if (localClient) return "local";
  if (qwenClient) return "qwen";
  return null;
}

function getQwenModelOrder(text, userIntent, userEmotion) {
  const msg = String(text || "")
    .toLowerCase()
    .trim();

  const isVeryHeavy =
    msg.length > 260 ||
    userIntent === "curhat" ||
    (userIntent === "minta_bantuan" && msg.length > 100) ||
    /menurut kamu|aku harus gimana|baiknya gimana|pilih mana|saran|nasihat|langkah demi langkah/.test(msg) ||
    ["sedih", "capek", "cemas", "kesepian"].includes(userEmotion);

  const orderedModels = isVeryHeavy ? [QWEN_MODEL_SMART, QWEN_MODEL_FALLBACK] : [QWEN_MODEL_FALLBACK, QWEN_MODEL_SMART];

  return orderedModels.filter(isTextChatModel).filter((model, index, models) => models.indexOf(model) === index);
}

// Adult-mode models go first; the normal chain stays behind them as fallback.
function getAdultProviders() {
  const providers = [];
  if (nineRouterClient && NINEROUTER_ADULT_MODELS.length) {
    // Same name as the normal 9Router route so cooldowns and the minimal payload apply.
    providers.push({ name: "ninerouter", label: "9Router (adult)", client: nineRouterClient, models: NINEROUTER_ADULT_MODELS });
  }
  if (openRouterClient && OPENROUTER_ADULT_MODELS.length) {
    providers.push({ name: "openrouter-adult", label: "OpenRouter (adult)", client: openRouterClient, models: OPENROUTER_ADULT_MODELS });
  }
  return providers;
}

function getProviderCandidatesForRoute(preferredProvider, text, userIntent, userEmotion, options = {}) {
  const adult = options.adult ? getAdultProviders() : [];
  const routed = getNormalProviderCandidates(preferredProvider, text, userIntent, userEmotion);
  return [...adult, ...routed];
}

function getNormalProviderCandidates(preferredProvider, text, userIntent, userEmotion) {
  const providers = getProviderCandidates().map((provider) =>
    provider.name !== "qwen"
      ? provider
      : {
          ...provider,
          models: getQwenModelOrder(text, userIntent, userEmotion),
        }
  );
  if (!preferredProvider) return providers;
  return [...providers.filter((provider) => provider.name === preferredProvider), ...providers.filter((provider) => provider.name !== preferredProvider)];
}

function prepareMessagesForProvider(messages, providerName) {
  if (providerName !== "local") return messages;

  let hasSystemMessage = false;
  const prepared = messages.map((message) => {
    if (message.role !== "system") return message;
    hasSystemMessage = true;
    const content = String(message.content || "");
    if (/\/no_think\b/i.test(content)) return message;
    return {
      ...message,
      content: `${content.trim()}\n\n/no_think`,
    };
  });

  if (!hasSystemMessage) {
    prepared.unshift({
      role: "system",
      content: "/no_think",
    });
  }

  return prepared;
}

function buildPayloadForProvider(provider, model, messages, userIntent) {
  // Keep the OpenAI-compatible payload minimal for GPT-OSS via Antigravity.
  // Provider-specific sampling options can cause avoidable 400 errors.
  if (provider.name === "ninerouter") {
    return {
      model,
      messages: prepareMessagesForProvider(messages, provider.name),
      stream: false,
    };
  }

  const payload = buildCompletionPayload(model, prepareMessagesForProvider(messages, provider.name), userIntent);

  if (provider.name === "local") {
    // Qwen3/Huihui still responds best to /no_think. These hints are harmless on
    // llama.cpp versions that support them and the text marker remains the fallback.
    payload.chat_template_kwargs = {
      enable_thinking: false,
    };
    payload.reasoning_effort = "none";
  }

  return payload;
}

function getModelCooldownMs(error) {
  const status = Number(error?.status || error?.statusCode || error?.response?.status || 0);
  if (status === 429 || status === 402) return 30 * 60 * 1000;
  if (status === 403 || status === 404) return 60 * 60 * 1000;
  return 0;
}

async function getReplyFromProviders(messages, userIntent, preferredProvider, rawUserText, userEmotion, options = {}) {
  const providers = getProviderCandidatesForRoute(preferredProvider, rawUserText, userIntent, userEmotion, options);
  const failures = [];
  for (const provider of providers) {
    const startIndex = provider.name === "ninerouter" ? 0 : (providerState[provider.name] || 0);
    for (let offset = 0; offset < provider.models.length; offset++) {
      const index = (startIndex + offset) % provider.models.length;
      const currentModel = provider.models[index];
      const cooldownKey = provider.name + ":" + currentModel;
      if (provider.name === "ninerouter" && (modelCooldowns.get(cooldownKey) || 0) > Date.now()) {
        failures.push(provider.label + ":" + currentModel + ":cooldown");
        continue;
      }
      try {
        const payload = buildPayloadForProvider(provider, currentModel, messages, userIntent);
        // Intimate scenes need room; the normal 80-160 token cap cuts them off mid-scene.
        if (options.adult && payload.max_tokens) payload.max_tokens = Math.max(payload.max_tokens, 1200);
        const response = await provider.client.chat.completions.create(payload);
        const rawReply = extractTextContent(response?.choices?.[0]?.message?.content);
        if (!rawReply) {
          console.warn(`[${provider.label}] Model '${currentModel}' mengembalikan balasan kosong. Coba sekali lagi di model yang sama...`);
          failures.push(`${provider.label}:${currentModel}:empty`);

          try {
            const retryResponse = await provider.client.chat.completions.create(payload);
            const retryReply = extractTextContent(retryResponse?.choices?.[0]?.message?.content);

            if (retryReply) {
              providerState[provider.name] = index;
              return {
                rawReply: retryReply,
                providerLabel: provider.label,
                model: currentModel,
                upstreamModel: typeof retryResponse?.model === "string" ? retryResponse.model.slice(0,120) : null,
              };
            }
          } catch (retryError) {
            console.warn(`[${provider.label}] Retry model '${currentModel}' gagal: ${retryError.message || retryError}`);
          }

          continue;
        }
        providerState[provider.name] = index;
        modelCooldowns.delete(cooldownKey);
        return {
          rawReply,
          providerLabel: provider.label,
          model: currentModel,
          upstreamModel: typeof response?.model === "string" ? response.model.slice(0,120) : null,
        };
      } catch (error) {
        if (shouldSwitchModel(error) || Number(error?.status || error?.statusCode) === 403) {
          const cooldown = provider.name === "ninerouter" ? getModelCooldownMs(error) : 0;
          if (cooldown) modelCooldowns.set(cooldownKey, Date.now() + cooldown);
          const reason = error.status || error.statusCode || error.code || error.message;
          console.warn(`[${provider.label}] Model '${currentModel}' gagal (${reason}). Beralih...`);
          failures.push(`${provider.label}:${currentModel}:${reason}`);
          continue;
        }
        throw error;
      }
    }
  }
  return {
    rawReply: "",
    failures,
  };
}

module.exports = {
  getProviderCandidatesForRoute,
  getProviderCandidates,
  getPrimaryRouteLabel,
  selectReasoningRoute,
  getReplyFromProviders,
  getProviderState: () => providerState,
  getModelCooldowns: () => new Map(modelCooldowns),
};
