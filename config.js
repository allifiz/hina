require("dotenv").config();
const OpenAI = require("openai");

function getEnvValue(name) {
  return String(process.env[name] || "").trim();
}

function normalizeNumber(number) {
  if (!number) return "";
  return String(number).trim().replace(/\D/g, "").replace(/^0/, "62");
}

// API Keys & URLs
const OPENROUTER_API_KEY = getEnvValue("OPENROUTER_API_KEY");
const OPENROUTER_SITE_URL = getEnvValue("OPENROUTER_SITE_URL") || "https://github.com/allif";
const OPENROUTER_APP_NAME = getEnvValue("OPENROUTER_APP_NAME") || "WhatsApp Bot Hina";
const OPENROUTER_MODEL = getEnvValue("OPENROUTER_MODEL");
const OPENROUTER_MODELS = getEnvValue("OPENROUTER_MODELS");
const QWEN_API_KEY = getEnvValue("QWEN_API_KEY");
const NINEROUTER_API_KEY = getEnvValue("NINEROUTER_API_KEY");
const NINEROUTER_BASE_URL = getEnvValue("NINEROUTER_BASE_URL") || "http://127.0.0.1:20128/v1";
// Search/fetch are opt-in: the 9Router Skills page alone does not enable providers.
// "ag" is the Antigravity Google Search grounding provider verified in this VPS dashboard.
// A separate Web Fetch provider is optional and stays disabled by default.
const NINEROUTER_WEB_SEARCH_MODEL = getEnvValue("NINEROUTER_WEB_SEARCH_MODEL") || "ag";
const NINEROUTER_WEB_FETCH_MODEL = getEnvValue("NINEROUTER_WEB_FETCH_MODEL");
// Old NINEROUTER_MODEL is preserved as an additional fallback for existing VPS .env files.
const NINEROUTER_MODEL = getEnvValue("NINEROUTER_MODEL") || "ag/gpt-oss-120b-medium";
const NINEROUTER_PRIMARY_MODEL = getEnvValue("NINEROUTER_PRIMARY_MODEL") || "openrouter/baidu/ernie-5.5-flash-preview:free";
const NINEROUTER_FALLBACK_MODELS = getEnvValue("NINEROUTER_FALLBACK_MODELS") || "ag/gpt-oss-120b-medium";
const NINEROUTER_AVAILABLE_MODELS = [
  NINEROUTER_PRIMARY_MODEL,
  ...NINEROUTER_FALLBACK_MODELS.split(",").map((model) => model.trim()),
  NINEROUTER_MODEL,
].filter((model, index, models) => model && models.indexOf(model) === index);
const TAVILY_API_KEY = getEnvValue("TAVILY_API_KEY");
// Optional models tried first while the owner's adult mode is on (comma-separated).
// Many default models soften or refuse explicit roleplay; point these at models that allow it.
const splitModels = (value) => value.split(",").map((model) => model.trim()).filter(Boolean);
const NINEROUTER_ADULT_MODELS = splitModels(getEnvValue("NINEROUTER_ADULT_MODELS"));
const OPENROUTER_ADULT_MODELS = splitModels(getEnvValue("OPENROUTER_ADULT_MODELS"));

// Local llama.cpp / OpenAI-compatible server
const LOCAL_MODEL_ENABLED = getEnvValue("LOCAL_MODEL_ENABLED").toLowerCase() !== "false";
const LOCAL_MODEL_BASE_URL = getEnvValue("LOCAL_MODEL_BASE_URL") || "http://127.0.0.1:8080/v1";
const LOCAL_MODEL_NAME = getEnvValue("LOCAL_MODEL_NAME") || "local-model";
const LOCAL_MODEL_API_KEY = getEnvValue("LOCAL_MODEL_API_KEY") || "local";

// Models
const QWEN_MODEL_SMART = getEnvValue("QWEN_MODEL_SMART") || "qwen3.7-plus";
const QWEN_MODEL_FALLBACK = getEnvValue("QWEN_MODEL_FALLBACK") || "qwen3.6-flash";
const QWEN_MODEL_VISION = getEnvValue("QWEN_MODEL_VISION") || "qwen3.5-plus-2026-02-15";
const QWEN_MODEL_IMAGE = getEnvValue("QWEN_MODEL_IMAGE") || "qwen-image";
const QWEN_MODEL_ASR = getEnvValue("QWEN_MODEL_ASR") || "qwen3-asr-flash-2025-09-08";
const QWEN_MODEL_TTS = getEnvValue("QWEN_MODEL_TTS") || "qwen3-tts-flash-2025-09-18";
const QWEN_TTS_VOICE = getEnvValue("QWEN_TTS_VOICE") || "Cherry";

// Owner & Partner
const OWNER_NUMBER = normalizeNumber(getEnvValue("OWNER_NUMBER") || "6285894138868");
const OWNER_NAME = getEnvValue("OWNER_NAME") || "Allif";
const PARTNER_NUMBER = normalizeNumber(getEnvValue("PARTNER_NUMBER") || "628515901030");
const PARTNER_NAME = getEnvValue("PARTNER_NAME") || "Sinta";
const OWNER_LID = getEnvValue("OWNER_LID") || "124197653196846@lid";
const PARTNER_LID = getEnvValue("PARTNER_LID") || "236549719511070@lid";
// Telegram numeric user ids (get yours from @userinfobot). Used when BOT_PLATFORM=telegram.
const OWNER_TELEGRAM_ID = getEnvValue("OWNER_TELEGRAM_ID").replace(/\D/g, "");
const PARTNER_TELEGRAM_ID = getEnvValue("PARTNER_TELEGRAM_ID").replace(/\D/g, "");

// System settings
const DB_FILE = getEnvValue("DB_FILE") || "./database.json";
const FFMPEG_PATH = getEnvValue("FFMPEG_PATH");
const MAX_IMAGE_SIZE_BYTES = 7 * 1024 * 1024;
const MAX_AUDIO_SIZE_BYTES = 10 * 1024 * 1024;
const MAX_HISTORY = 10;
const VALID_MOODS = ["ceria", "senang", "marah", "sedih", "cemburu", "malu", "mengantuk", "biasa", "kesal", "penasaran"];

if (!NINEROUTER_API_KEY && !LOCAL_MODEL_ENABLED && !OPENROUTER_API_KEY && !QWEN_API_KEY) {
  console.error("Tidak ada provider AI aktif. Isi NINEROUTER_API_KEY atau aktifkan provider lain di .env");
  process.exit(1);
}

// Initialize OpenAI-compatible clients
const localClient = LOCAL_MODEL_ENABLED
  ? new OpenAI({
      apiKey: LOCAL_MODEL_API_KEY,
      baseURL: LOCAL_MODEL_BASE_URL,
      timeout: 120000,
      maxRetries: 0,
    })
  : null;

const openRouterClient = OPENROUTER_API_KEY
  ? new OpenAI({
      apiKey: OPENROUTER_API_KEY,
      baseURL: "https://openrouter.ai/api/v1",
      defaultHeaders: {
        "HTTP-Referer": OPENROUTER_SITE_URL,
        "X-Title": OPENROUTER_APP_NAME,
      },
    })
  : null;

const qwenClient = QWEN_API_KEY
  ? new OpenAI({
      apiKey: QWEN_API_KEY,
      baseURL: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
    })
  : null;

// Local 9Router proxy on the same VPS (OpenAI-compatible API).
const nineRouterClient = NINEROUTER_API_KEY
  ? new OpenAI({
      apiKey: NINEROUTER_API_KEY,
      baseURL: NINEROUTER_BASE_URL,
      timeout: 90000,
      maxRetries: 0,
    })
  : null;

// Available models
function isTextChatModel(model) {
  return model && !/(^|[-_])vl([-_]|$)|vision/i.test(String(model || ""));
}

const LOCAL_AVAILABLE_MODELS = LOCAL_MODEL_ENABLED && LOCAL_MODEL_NAME ? [LOCAL_MODEL_NAME] : [];

const OPENROUTER_AVAILABLE_MODELS = [
  ...OPENROUTER_MODELS.split(",")
    .map((model) => model.trim())
    .filter(Boolean),
  OPENROUTER_MODEL,
  "openrouter/owl-alpha",
].filter((model, index, models) => model && models.indexOf(model) === index);

const QWEN_AVAILABLE_MODELS = [QWEN_MODEL_SMART, QWEN_MODEL_FALLBACK].filter(isTextChatModel).filter((model, index, models) => models.indexOf(model) === index);

module.exports = {
  getEnvValue,
  normalizeNumber,
  // API Keys
  OPENROUTER_API_KEY,
  OPENROUTER_SITE_URL,
  OPENROUTER_APP_NAME,
  OPENROUTER_MODEL,
  OPENROUTER_MODELS,
  QWEN_API_KEY,
  NINEROUTER_API_KEY,
  NINEROUTER_BASE_URL,
  NINEROUTER_WEB_SEARCH_MODEL,
  NINEROUTER_WEB_FETCH_MODEL,
  NINEROUTER_MODEL,
  NINEROUTER_PRIMARY_MODEL,
  NINEROUTER_FALLBACK_MODELS,
  NINEROUTER_AVAILABLE_MODELS,
  TAVILY_API_KEY,
  NINEROUTER_ADULT_MODELS,
  OPENROUTER_ADULT_MODELS,
  // Local model
  LOCAL_MODEL_ENABLED,
  LOCAL_MODEL_BASE_URL,
  LOCAL_MODEL_NAME,
  LOCAL_MODEL_API_KEY,
  // Models
  QWEN_MODEL_SMART,
  QWEN_MODEL_FALLBACK,
  QWEN_MODEL_VISION,
  QWEN_MODEL_IMAGE,
  QWEN_MODEL_ASR,
  QWEN_MODEL_TTS,
  QWEN_TTS_VOICE,
  // Owner & Partner
  OWNER_NUMBER,
  OWNER_NAME,
  PARTNER_NUMBER,
  PARTNER_NAME,
  OWNER_LID,
  PARTNER_LID,
  OWNER_TELEGRAM_ID,
  PARTNER_TELEGRAM_ID,
  // System settings
  DB_FILE,
  FFMPEG_PATH,
  MAX_IMAGE_SIZE_BYTES,
  MAX_AUDIO_SIZE_BYTES,
  MAX_HISTORY,
  VALID_MOODS,
  // Clients
  nineRouterClient,
  localClient,
  openRouterClient,
  qwenClient,
  LOCAL_AVAILABLE_MODELS,
  OPENROUTER_AVAILABLE_MODELS,
  QWEN_AVAILABLE_MODELS,
};
