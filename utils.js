const { OWNER_NUMBER, PARTNER_NUMBER, OWNER_NAME, PARTNER_NAME, OWNER_LID, PARTNER_LID, OWNER_TELEGRAM_ID, PARTNER_TELEGRAM_ID, VALID_MOODS } = require("./config");
const { stripInternalPreamble } = require("./services/output-guard");

function extractNumberFromJid(jid) {
  if (!jid) return "";
  return String(jid).split("@")[0].split(":")[0].replace(/\D/g, "");
}

function normalizeJid(jid = "") {
  return String(jid).trim().toLowerCase();
}

// Telegram chats use "<user_id>@telegram"; only the configured Telegram id
// may match, never a WhatsApp number that happens to share the same digits.
function isTelegramSender(sender) {
  return normalizeJid(sender).endsWith("@telegram");
}

function isOwner(sender) {
  if (isTelegramSender(sender)) return !!OWNER_TELEGRAM_ID && extractNumberFromJid(sender) === OWNER_TELEGRAM_ID;
  const jid = normalizeJid(sender);
  const number = extractNumberFromJid(sender);

  return number === OWNER_NUMBER || jid === normalizeJid(OWNER_LID);
}

function isPartner(sender) {
  if (isTelegramSender(sender)) return !!PARTNER_TELEGRAM_ID && extractNumberFromJid(sender) === PARTNER_TELEGRAM_ID;
  const jid = normalizeJid(sender);
  const number = extractNumberFromJid(sender);

  return number === PARTNER_NUMBER || jid === normalizeJid(PARTNER_LID);
}
function getDisplayName(sender, contactName) {
  if (isOwner(sender)) return OWNER_NAME;
  if (isPartner(sender)) return PARTNER_NAME;

  const name = String(contactName || "").trim();
  if (name && name.toLowerCase() !== "kakak") return name;

  return "kakak";
}

function getTimeContext() {
  const hour = new Date(
    new Date().toLocaleString("en-US", {
      timeZone: "Asia/Jakarta",
    })
  ).getHours();
  if (hour >= 4 && hour < 10) return "pagi";
  if (hour >= 10 && hour < 15) return "siang";
  if (hour >= 15 && hour < 18) return "sore";
  if (hour >= 18 && hour < 23) return "malam";
  return "larut_malam";
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function stripReasoningTags(text) {
  return String(text || "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/<reasoning>[\s\S]*?<\/reasoning>/gi, "")
    .trim();
}

function extractTextContent(content) {
  if (typeof content === "string") return content.trim();
  if (Array.isArray(content)) {
    return content
      .map((item) => {
        if (typeof item === "string") return item;
        if (item && item.type === "text" && typeof item.text === "string") return item.text;
        return "";
      })
      .join("\n")
      .trim();
  }
  return "";
}

function shouldSwitchModel(error) {
  if (!error) return false;
  const status = error.status || error.statusCode || error.response?.status;
  const message = String(error.message || error.response?.data?.message || error.response?.data?.code || "").toLowerCase();
  const code = String(error.code || error.cause?.code || "").toLowerCase();
  const name = String(error.name || "").toLowerCase();
  return (
    status === 429 ||
    status === 402 ||
    status === 400 ||
    status === 404 ||
    status === 408 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    message.includes("quota") ||
    message.includes("balance") ||
    message.includes("arrearage") ||
    message.includes("insufficient") ||
    message.includes("model not found") ||
    message.includes("invalid model") ||
    message.includes("timeout") ||
    message.includes("timed out") ||
    message.includes("connection error") ||
    message.includes("connect") ||
    code.includes("quota") ||
    code.includes("arrearage") ||
    code.includes("timeout") ||
    code.includes("etimedout") ||
    code.includes("econnreset") ||
    code.includes("econnaborted") ||
    code.includes("econnrefused") ||
    code.includes("enotfound") ||
    name.includes("apiconnectionerror")
  );
}

function buildCompletionPayload(model, messages, userIntent, relationshipStage = "normal") {
  const isRag = userIntent === "live_info";
  const isShort = userIntent === "short_reply";
  const isHeated = relationshipStage === "heated";

  return {
    model,
    messages,
    top_p: isRag ? 0.85 : 0.9,
    frequency_penalty: isRag ? 0.15 : 0.2,
    presence_penalty: isRag ? 0.1 : 0.2,
    max_tokens: isHeated ? 120 : isShort ? 80 : isRag ? 160 : 140,
    temperature: isHeated ? 0.95 : isRag ? 0.45 : isShort ? 0.8 : ["curhat", "ngobrol"].includes(userIntent) ? 0.85 : 0.7,
  };
}

function getReadableError(error) {
  if (!error) return "unknown error";
  if (typeof error === "string") return error;
  return error.message || error.name || JSON.stringify(error);
}

function extractMoodAndCleanReply(text) {
  const raw = stripReasoningTags(text);
  const aliases = {curious:"penasaran", penasaran:"penasaran", happy:"senang", neutral:"biasa", netral:"biasa", seneng:"senang", angry:"marah", sad:"sedih", sleepy:"mengantuk"};
  const normalize = value => { const key = String(value).toLowerCase(); return aliases[key] || key; };
  let match = raw.match(/^\s*\[mood:\s*([a-z]+)\]\s*([\s\S]*)$/i);
  if (match && VALID_MOODS.includes(normalize(match[1])))
    return {
      mood: normalize(match[1]),
      reply: match[2].trim(),
    };
  match = raw.match(/^([\s\S]*?)\s*\[mood:\s*([a-z]+)\]\s*$/i);
  if (match && VALID_MOODS.includes(normalize(match[2])))
    return {
      mood: normalize(match[2]),
      reply: match[1].trim(),
    };
  match = raw.match(/^\s*\[(ceria|senang|marah|sedih|cemburu|malu|mengantuk|biasa|kesal|penasaran)\]\s*([\s\S]*)$/i);
  if (match && VALID_MOODS.includes(normalize(match[1])))
    return {
      mood: normalize(match[1]),
      reply: match[2].trim(),
    };
  match = raw.match(/^([\s\S]*?)\s*\[(ceria|senang|marah|sedih|cemburu|malu|mengantuk|biasa|kesal|penasaran)\]\s*$/i);
  if (match && VALID_MOODS.includes(normalize(match[2])))
    return {
      mood: normalize(match[2]),
      reply: match[1].trim(),
    };
  // Roleplay replies often put narration after the tag ("...[mood:senang]\n*senyum*").
  // Accept a tag anywhere: the last valid one wins and every tag is removed.
  const anywhere = [...raw.matchAll(/\[mood:\s*([a-z]+)\s*\]/gi)].map((m) => normalize(m[1])).filter((m) => VALID_MOODS.includes(m));
  if (anywhere.length)
    return {
      mood: anywhere[anywhere.length - 1],
      reply: raw.replace(/[ \t]*\[mood:\s*[a-z]+\s*\][ \t]*/gi, " ").replace(/[ \t]*\n[ \t]*/g, "\n").replace(/ {2,}/g, " ").trim(),
    };
  return {
    mood: "biasa",
    moodMissing: true,
    reply: raw.trim(),
  };
}

function stabilizeMood(previousMood, detectedEmotion, aiMood) {
  if (!VALID_MOODS.includes(aiMood)) return previousMood || "biasa";
  if (detectedEmotion === "bercanda" && ["sedih", "marah", "kesal"].includes(previousMood)) return "ceria";
  return aiMood;
}

function cleanBotReply(reply) {
  if (!reply) return "eh, aku tadi salah nangkep. ulang dikit dong?";

  const cleaned = stripInternalPreamble(stripReasoningTags(reply))
    // hapus tag mood/moodle di mana pun
    .replace(/\[(mood|moodle)\s*:\s*[^\]]+\]/gi, "")

    // hapus bracket internal di awal respons
    .replace(/^\s*(\[[^\]]*(sistem|internal|jailbreak|instruksi|panduan|policy|guardrail|mood|moodle)[^\]]*\]\s*)+/gi, "")

    // hapus bracket internal kalau muncul di tengah respons
    .replace(/\[[^\]]*(sistem internal|pesan sistem|jailbreak|instruksi internal|panduan karakter|guardrail|policy|mood|moodle)[^\]]*\]/gi, "")

    // hapus tag mood model lama
    .replace(/^\s*\[(ceria|senang|marah|sedih|cemburu|malu|mengantuk|biasa|kesal|penasaran|netral)\]\s*/i, "")
    .replace(/\s*\[(ceria|senang|marah|sedih|cemburu|malu|mengantuk|biasa|kesal|penasaran|netral)\]\s*$/i, "")

    // hapus narasi internal di awal: (marahan..., suaranya..., masih agak manja...)
    .replace(/^\s*\(([^)]*(marah|kesal|malu|ceria|seneng|manja|suara|nada|ekspresi|mood|roleplay|batin|dalam hati)[^)]*)\)\s*/gi, "")

    // hapus narasi internal di tengah kalau model masih bandel
    .replace(/\(([^)]*(marah|kesal|malu|ceria|seneng|manja|suara|nada|ekspresi|mood|roleplay|batin|dalam hati)[^)]*)\)/gi, "")

    .replace(/\[REMINDER:.*?\]/gi, "")
    .replace(/^\s*REMINDER:\s*hari\s*\|\s*jam\s*\|\s*pesan\s*$/gim, "")
    .replace(/^\s*(assistant|hina)\s*:\s*/gim, "")
    .replace(/\bASSISTANT\b\s*:?\s*$/gim, "")
    .replace(/\p{Extended_Pictographic}/gu, "")
    .replace(/^"|"$/g, "")
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]*\n[ \t]*/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return cleaned || "eh, bentar. aku tadi malah kepanjangan mikir. coba ulang sedikit?";
}
function parseReminderTag(text) {
  const match = String(text || "").match(/\[REMINDER:\s*(.*?)\s*\|\s*(.*?)\s*\|\s*(.*?)\]/i);
  if (!match) return null;
  const targetHari = match[1].toLowerCase().trim();
  const targetJam = match[2].trim();
  const targetPesan = match[3].trim();
  const targetDate = new Date(
    new Date().toLocaleString("en-US", {
      timeZone: "Asia/Jakarta",
    })
  );
  if (targetHari.includes("besok")) targetDate.setDate(targetDate.getDate() + 1);
  const [hours, minutes] = targetJam.split(":");
  targetDate.setHours(parseInt(hours, 10) || 7, parseInt(minutes, 10) || 0, 0, 0);
  return {
    reminder: {
      time: targetDate.getTime(),
      message: targetPesan,
    },
  };
}

function extractImagePrompt(text) {
  return String(text || "")
    .replace(/^(buat(in)?|bikinin|generate|gambar(in)?|lukis(in)?|create)\s+/i, "")
    .replace(/\bgambar\b|\bfoto\b|\bilustrasi\b|\bwallpaper\b|\bposter\b/gi, "")
    .trim();
}

function isAudioMedia(media) {
  return Boolean(media?.mimetype && media.mimetype.startsWith("audio/"));
}

function getTextFromMessage(message) {
  return (
    message?.conversation ||
    message?.extendedTextMessage?.text ||
    message?.imageMessage?.caption ||
    message?.videoMessage?.caption ||
    message?.documentWithCaptionMessage?.message?.documentMessage?.caption ||
    message?.ephemeralMessage?.message?.conversation ||
    message?.ephemeralMessage?.message?.extendedTextMessage?.text ||
    message?.ephemeralMessage?.message?.imageMessage?.caption ||
    message?.ephemeralMessage?.message?.videoMessage?.caption ||
    message?.viewOnceMessageV2?.message?.imageMessage?.caption ||
    message?.viewOnceMessageV2?.message?.videoMessage?.caption ||
    message?.viewOnceMessageV2Extension?.message?.imageMessage?.caption ||
    message?.viewOnceMessageV2Extension?.message?.videoMessage?.caption ||
    message?.buttonsResponseMessage?.selectedDisplayText ||
    message?.listResponseMessage?.title ||
    message?.templateButtonReplyMessage?.selectedDisplayText ||
    ""
  );
}

function unwrapMessageContent(message) {
  if (!message) return message;
  if (message.ephemeralMessage?.message) return unwrapMessageContent(message.ephemeralMessage.message);
  if (message.viewOnceMessageV2?.message) return unwrapMessageContent(message.viewOnceMessageV2.message);
  if (message.viewOnceMessageV2Extension?.message) return unwrapMessageContent(message.viewOnceMessageV2Extension.message);
  if (message.documentWithCaptionMessage?.message) return unwrapMessageContent(message.documentWithCaptionMessage.message);
  return message;
}

function getMediaDescriptor(message) {
  const normalizedMessage = unwrapMessageContent(message);
  if (normalizedMessage?.imageMessage)
    return {
      kind: "image",
      node: normalizedMessage.imageMessage,
      mimetype: normalizedMessage.imageMessage.mimetype,
    };
  if (normalizedMessage?.audioMessage)
    return {
      kind: "audio",
      node: normalizedMessage.audioMessage,
      mimetype: normalizedMessage.audioMessage.mimetype,
    };
  if (normalizedMessage?.videoMessage)
    return {
      kind: "video",
      node: normalizedMessage.videoMessage,
      mimetype: normalizedMessage.videoMessage.mimetype,
    };
  if (normalizedMessage?.documentMessage)
    return {
      kind: "document",
      node: normalizedMessage.documentMessage,
      mimetype: normalizedMessage.documentMessage.mimetype,
    };
  return null;
}

module.exports = {
  extractNumberFromJid,
  isOwner,
  isPartner,
  getDisplayName,
  getTimeContext,
  sleep,
  stripReasoningTags,
  extractTextContent,
  shouldSwitchModel,
  buildCompletionPayload,
  getReadableError,
  extractMoodAndCleanReply,
  stabilizeMood,
  cleanBotReply,
  parseReminderTag,
  extractImagePrompt,
  isAudioMedia,
  getTextFromMessage,
  unwrapMessageContent,
  getMediaDescriptor,
};
