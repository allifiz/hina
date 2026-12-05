// Telegram Bot API adapter that looks like a Baileys socket.
//
// index.js was written against Baileys (sock.ev, sock.sendMessage,
// sock.sendPresenceUpdate). This adapter exposes the same surface, backed by
// Telegram long polling, so all of Hina's logic runs unchanged on Telegram.
//
// Chat ids are mapped to pseudo-JIDs "<chat_id>@telegram" so they never collide
// with WhatsApp JIDs (@s.whatsapp.net / @lid) stored in the same database.

const { EventEmitter } = require("node:events");
const { toTelegramHtml } = require("./roleplay-format");

const JID_SUFFIX = "@telegram";
const API_BASE = "https://api.telegram.org";
const MAX_TEXT = 4096;
const MAX_CAPTION = 1024;

function toTelegramJid(chatId) {
  return `${chatId}${JID_SUFFIX}`;
}

function isTelegramJid(jid) {
  return /^-?\d+@telegram$/.test(String(jid || ""));
}

function chatIdFromJid(jid) {
  if (!isTelegramJid(jid)) throw new Error(`Bukan chat Telegram: ${jid}`);
  return String(jid).slice(0, -JID_SUFFIX.length);
}

function splitText(text, limit = MAX_TEXT) {
  const value = String(text ?? "");
  if (value.length <= limit) return [value];
  const parts = [];
  let rest = value;
  while (rest.length > limit) {
    let cut = rest.lastIndexOf("\n", limit);
    if (cut < limit * 0.5) cut = rest.lastIndexOf(" ", limit);
    if (cut < limit * 0.5) cut = limit;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(/^\s+/, "");
  }
  if (rest) parts.push(rest);
  return parts;
}

class TelegramApiError extends Error {
  constructor(method, status, description) {
    super(`Telegram ${method} gagal (${status}): ${description}`);
    this.status = status;
  }
}

// Telegram's own italic formatting arrives as entities, not markup. Turn italic
// spans into *...* so Hina reads them as the user's roleplay narration.
function italicEntitiesToNarration(text, entities) {
  const value = String(text || "");
  const spans = (Array.isArray(entities) ? entities : [])
    .filter((e) => e && e.type === "italic" && e.length > 0)
    .sort((a, b) => b.offset - a.offset);
  let result = value;
  for (const { offset, length } of spans) {
    // Offsets are UTF-16 code units, the same unit JS strings use.
    const inner = result.slice(offset, offset + length);
    const trimmed = inner.trim();
    if (!trimmed || trimmed.includes("\n")) continue;
    const lead = inner.slice(0, inner.indexOf(trimmed));
    const tail = inner.slice(lead.length + trimmed.length);
    result = result.slice(0, offset) + lead + "*" + trimmed + "*" + tail + result.slice(offset + length);
  }
  return result;
}

// Converts a Telegram update into the Baileys message shape index.js reads.
function updateToBaileysMessage(update) {
  const m = update?.message;
  if (!m || !m.chat) return null;
  const from = m.from || {};
  const pushName = [from.first_name, from.last_name].filter(Boolean).join(" ") || from.username || "";
  const caption = italicEntitiesToNarration(m.caption || "", m.caption_entities);
  let message = null;

  if (typeof m.text === "string") {
    message = { conversation: italicEntitiesToNarration(m.text, m.entities) };
  } else if (Array.isArray(m.photo) && m.photo.length) {
    const largest = m.photo[m.photo.length - 1];
    message = { imageMessage: { caption, mimetype: "image/jpeg", telegramFileId: largest.file_id } };
  } else if (m.document && /^image\//.test(m.document.mime_type || "")) {
    message = { imageMessage: { caption, mimetype: m.document.mime_type, telegramFileId: m.document.file_id } };
  } else if (m.voice) {
    message = { audioMessage: { mimetype: m.voice.mime_type || "audio/ogg", ptt: true, telegramFileId: m.voice.file_id } };
  } else if (m.audio) {
    message = { audioMessage: { mimetype: m.audio.mime_type || "audio/mpeg", telegramFileId: m.audio.file_id } };
  } else if (caption) {
    // Video, documents etc.: keep only the caption text, as Hina does on WhatsApp.
    message = { conversation: caption };
  }
  if (!message) return null;

  const isPrivate = m.chat.type === "private";
  return {
    key: {
      // Non-private chats get the WhatsApp group suffix so index.js skips them.
      remoteJid: isPrivate ? toTelegramJid(m.chat.id) : `${m.chat.id}@g.us`,
      fromMe: false,
      id: String(m.message_id),
    },
    pushName,
    messageTimestamp: m.date,
    message,
  };
}

function createTelegramSocket({ token, pollTimeoutSec = 50, dropPendingUpdates = false, fetchImpl = fetch } = {}) {
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN belum diisi di .env");
  const ev = new EventEmitter();
  let running = true;
  let offset = 0;
  let abort = null;
  let me = null;

  async function call(method, params = {}, { signal } = {}) {
    const hasFile = Object.values(params).some((v) => Buffer.isBuffer(v?.data));
    let body;
    let headers;
    if (hasFile) {
      body = new FormData();
      for (const [key, value] of Object.entries(params)) {
        if (value === undefined || value === null) continue;
        if (Buffer.isBuffer(value?.data)) {
          body.append(key, new Blob([value.data], { type: value.mimetype || "application/octet-stream" }), value.filename || key);
        } else {
          body.append(key, typeof value === "object" ? JSON.stringify(value) : String(value));
        }
      }
    } else {
      body = JSON.stringify(params);
      headers = { "Content-Type": "application/json" };
    }
    const res = await fetchImpl(`${API_BASE}/bot${token}/${method}`, { method: "POST", body, headers, signal });
    let json;
    try {
      json = await res.json();
    } catch {
      throw new TelegramApiError(method, res.status, "respons bukan JSON");
    }
    if (!json.ok) throw new TelegramApiError(method, json.error_code || res.status, json.description || "unknown");
    return json.result;
  }

  async function downloadFile(fileId) {
    const file = await call("getFile", { file_id: fileId });
    if (!file?.file_path) throw new Error("File Telegram tidak punya file_path (mungkin > 20MB)");
    const res = await fetchImpl(`${API_BASE}/file/bot${token}/${file.file_path}`);
    if (!res.ok) throw new Error(`Gagal download file Telegram (${res.status})`);
    return Buffer.from(await res.arrayBuffer());
  }

  async function sendMessage(jid, content = {}) {
    const chat_id = chatIdFromJid(jid);
    if (content.image) {
      const caption = content.caption ? String(content.caption).slice(0, MAX_CAPTION) : undefined;
      return call("sendPhoto", { chat_id, photo: { data: content.image, mimetype: "image/png", filename: "image.png" }, caption });
    }
    if (content.audio) {
      const mimetype = String(content.mimetype || "audio/ogg");
      if (content.ptt && /ogg/.test(mimetype)) {
        return call("sendVoice", { chat_id, voice: { data: content.audio, mimetype: "audio/ogg", filename: "voice.ogg" } });
      }
      return call("sendAudio", { chat_id, audio: { data: content.audio, mimetype, filename: "audio" } });
    }
    if (content.document) {
      return call("sendDocument", {
        chat_id,
        document: { data: content.document, mimetype: content.mimetype, filename: content.fileName || "file" },
      });
    }
    if (typeof content.text === "string") {
      let last;
      for (const part of splitText(content.text)) {
        if (!part.trim()) continue;
        if (!content.roleplay) {
          last = await call("sendMessage", { chat_id, text: part });
          continue;
        }
        try {
          last = await call("sendMessage", { chat_id, text: toTelegramHtml(part), parse_mode: "HTML" });
        } catch (error) {
          // Malformed markup must never lose the reply: resend as plain text.
          if (error.status !== 400) throw error;
          last = await call("sendMessage", { chat_id, text: part });
        }
      }
      return last;
    }
    throw new Error("Jenis pesan belum didukung adapter Telegram");
  }

  async function sendPresenceUpdate(mode, jid) {
    // Telegram has no "paused": the typing indicator expires by itself.
    if (mode !== "composing" && mode !== "recording") return;
    if (!isTelegramJid(jid)) return;
    await call("sendChatAction", { chat_id: chatIdFromJid(jid), action: mode === "recording" ? "record_voice" : "typing" });
  }

  function close(error) {
    if (!running) return;
    running = false;
    if (abort) abort.abort();
    ev.emit("connection.update", { connection: "close", lastDisconnect: { error } });
  }

  async function pollLoop() {
    let failures = 0;
    while (running) {
      abort = new AbortController();
      try {
        const updates = await call(
          "getUpdates",
          { offset, timeout: pollTimeoutSec, allowed_updates: ["message"] },
          { signal: abort.signal }
        );
        failures = 0;
        for (const update of updates) {
          offset = update.update_id + 1;
          const msg = updateToBaileysMessage(update);
          if (msg) ev.emit("messages.upsert", { messages: [msg], type: "notify" });
        }
      } catch (error) {
        if (!running) return;
        // 401: wrong token. 409: another process is polling the same bot.
        if (error.status === 401 || error.status === 409) return close(error);
        failures += 1;
        const delay = Math.min(30000, 1000 * 2 ** Math.min(failures, 5));
        console.warn(`[Telegram] Polling gagal: ${error.message}. Coba lagi ${Math.round(delay / 1000)} detik.`);
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }

  async function start() {
    try {
      me = await call("getMe");
      // getUpdates refuses to work while a webhook is set.
      await call("deleteWebhook", { drop_pending_updates: !!dropPendingUpdates });
    } catch (error) {
      return close(error);
    }
    ev.emit("connection.update", { connection: "open" });
    pollLoop();
  }

  // Let callers attach listeners before the first event fires.
  setImmediate(start);

  return {
    ev,
    sendMessage,
    sendPresenceUpdate,
    downloadFile,
    end: () => close(new Error("closed")),
    get user() {
      return me;
    },
  };
}

module.exports = {
  createTelegramSocket,
  updateToBaileysMessage,
  italicEntitiesToNarration,
  splitText,
  toTelegramJid,
  isTelegramJid,
  chatIdFromJid,
};
