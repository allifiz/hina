const test = require("node:test");
const assert = require("node:assert/strict");
const {
  createTelegramSocket,
  updateToBaileysMessage,
  splitText,
  isTelegramJid,
} = require("../services/telegram-adapter");
const { getTextFromMessage, getMediaDescriptor } = require("../utils");

function fakeFetch(handlers) {
  const calls = [];
  const impl = async (url, init = {}) => {
    const method = String(url).split("/").pop();
    const body = typeof init.body === "string" ? JSON.parse(init.body) : init.body;
    calls.push({ method, body, url: String(url) });
    const handler = handlers[method];
    const result = handler ? await handler(body, init) : true;
    if (result && result.__error) return { status: result.__error, json: async () => ({ ok: false, error_code: result.__error, description: "err" }) };
    return { ok: true, status: 200, json: async () => ({ ok: true, result }), arrayBuffer: async () => Buffer.from("FILE") };
  };
  return { impl, calls };
}

test("text, photo and voice updates map to the Baileys shape Hina reads", () => {
  const base = { chat: { id: 42, type: "private" }, from: { first_name: "Budi" }, message_id: 7, date: 1 };
  const text = updateToBaileysMessage({ message: { ...base, text: "halo" } });
  assert.equal(text.key.remoteJid, "42@telegram");
  assert.equal(text.pushName, "Budi");
  assert.equal(getTextFromMessage(text.message), "halo");

  const photo = updateToBaileysMessage({ message: { ...base, caption: "ini apa", photo: [{ file_id: "s" }, { file_id: "big" }] } });
  assert.equal(getTextFromMessage(photo.message), "ini apa");
  const img = getMediaDescriptor(photo.message);
  assert.equal(img.kind, "image");
  assert.equal(img.node.telegramFileId, "big");

  const voice = updateToBaileysMessage({ message: { ...base, voice: { file_id: "v", mime_type: "audio/ogg" } } });
  assert.equal(getMediaDescriptor(voice.message).kind, "audio");

  const group = updateToBaileysMessage({ message: { ...base, chat: { id: -5, type: "group" }, text: "hai" } });
  assert.ok(group.key.remoteJid.endsWith("@g.us"), "groups are skipped like WhatsApp groups");
  assert.equal(updateToBaileysMessage({ message: { ...base, sticker: {} } }), null);
});

test("long replies are split under Telegram's 4096 limit", () => {
  const parts = splitText("a ".repeat(5000));
  assert.ok(parts.length > 1);
  assert.ok(parts.every((p) => p.length <= 4096));
  assert.equal(isTelegramJid("42@telegram"), true);
  assert.equal(isTelegramJid("62812@s.whatsapp.net"), false);
});

test("socket polls updates, emits messages and sends replies", async () => {
  let polled = 0;
  let sock;
  const { impl, calls } = fakeFetch({
    getMe: () => ({ username: "hina_bot" }),
    getUpdates: async () => {
      polled += 1;
      if (polled === 1) return [{ update_id: 10, message: { chat: { id: 42, type: "private" }, from: {}, message_id: 1, date: 1, text: "hai" } }];
      sock.end();
      return [];
    },
  });
  sock = createTelegramSocket({ token: "T", fetchImpl: impl });
  const events = [];
  sock.ev.on("connection.update", (u) => events.push(u.connection));
  const received = new Promise((resolve) => sock.ev.on("messages.upsert", ({ messages }) => resolve(messages[0])));
  const msg = await received;
  assert.equal(msg.key.remoteJid, "42@telegram");
  assert.equal(sock.user.username, "hina_bot");

  await sock.sendMessage("42@telegram", { text: "halo juga" });
  await sock.sendPresenceUpdate("composing", "42@telegram");
  await sock.sendPresenceUpdate("paused", "42@telegram");
  await assert.rejects(sock.sendMessage("62812@s.whatsapp.net", { text: "x" }), /Bukan chat Telegram/);

  const send = calls.find((c) => c.method === "sendMessage");
  assert.deepEqual(send.body, { chat_id: "42", text: "halo juga" });
  assert.equal(calls.filter((c) => c.method === "sendChatAction").length, 1);
  assert.ok(calls.some((c) => c.method === "deleteWebhook"));
  assert.equal(calls.find((c) => c.method === "getUpdates" && c.body.offset === 11)?.body.offset, 11);
  assert.equal(events[0], "open");
});

test("voice replies use sendVoice with multipart upload", async () => {
  const { impl, calls } = fakeFetch({ getMe: () => ({}), getFile: () => ({ file_path: "voice/a.oga" }), getUpdates: () => new Promise(() => {}) });
  const sock = createTelegramSocket({ token: "T", fetchImpl: impl });
  await sock.sendMessage("42@telegram", { audio: Buffer.from("ogg"), mimetype: "audio/ogg; codecs=opus", ptt: true });
  const voice = calls.find((c) => c.method === "sendVoice");
  assert.ok(voice.body instanceof FormData);
  assert.equal(voice.body.get("chat_id"), "42");
  assert.equal(await sock.downloadFile("abc").then(String), "FILE");
  sock.ev.on("connection.update", () => {});
  sock.end();
});

test("invalid token closes with status 401 so index.js stops retrying", async () => {
  const { impl } = fakeFetch({ getMe: () => ({ __error: 401 }) });
  const sock = createTelegramSocket({ token: "bad", fetchImpl: impl });
  const update = await new Promise((resolve) => sock.ev.on("connection.update", resolve));
  assert.equal(update.connection, "close");
  assert.equal(update.lastDisconnect.error.status, 401);
});

test("Telegram owner is matched only by OWNER_TELEGRAM_ID", () => {
  const code = `
    process.env.OWNER_TELEGRAM_ID="555"; process.env.PARTNER_TELEGRAM_ID="777";
    process.env.OWNER_NUMBER="6281111"; process.env.LOCAL_MODEL_ENABLED="true";
    const u=require("./utils");
    console.log(JSON.stringify([u.isOwner("555@telegram"),u.isOwner("6281111@telegram"),u.isPartner("777@telegram"),u.isOwner("6281111@s.whatsapp.net")]));
  `;
  const out = require("node:child_process").execFileSync(process.execPath, ["-e", code], { cwd: require("node:path").join(__dirname, ".."), env: { PATH: process.env.PATH } }).toString().trim();
  assert.deepEqual(JSON.parse(out.split("\n").pop()), [true, false, true, true]);
});

test("BOT_PLATFORM can enable WhatsApp, Telegram or both", () => {
  const { parsePlatforms } = require("../services/platforms");
  assert.deepEqual(parsePlatforms(""), ["whatsapp"]);
  assert.deepEqual(parsePlatforms("telegram"), ["telegram"]);
  assert.deepEqual(parsePlatforms("whatsapp,telegram"), ["whatsapp", "telegram"]);
  assert.deepEqual(parsePlatforms("telegram, wa"), ["whatsapp", "telegram"]);
  assert.deepEqual(parsePlatforms("both"), ["whatsapp", "telegram"]);
  assert.deepEqual(parsePlatforms("discord"), ["whatsapp"]);
});

test("index.js routes service messages to the chat's own platform", () => {
  const content = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "index.js"), "utf8");
  assert.match(content, /isTelegramJid\(jid\) \? "telegram" : "whatsapp"/);
  assert.match(content, /PLATFORMS\.map\(\(platform\) =>/);
});

test("index.js loads .env before reading BOT_PLATFORM", () => {
  const content = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "index.js"), "utf8");
  const dotenvAt = content.indexOf('require("dotenv").config(');
  assert.ok(dotenvAt >= 0, "index.js must load dotenv itself");
  assert.ok(dotenvAt < content.indexOf("process.env.BOT_PLATFORM"));
});

test("roleplay replies go out as Telegram HTML italics, with plain-text fallback", async () => {
  let failOnce = true;
  const { impl, calls } = fakeFetch({ getMe: () => ({}), getUpdates: () => new Promise(() => {}),
    sendMessage: (body) => (body.parse_mode && body.text.includes("rusak") && failOnce ? (failOnce = false, { __error: 400 }) : true) });
  const sock = createTelegramSocket({ token: "T", fetchImpl: impl });
  await sock.sendMessage("42@telegram", { text: "*peluk*\nhai <3", roleplay: true });
  const html = calls.filter((c) => c.method === "sendMessage")[0].body;
  assert.equal(html.parse_mode, "HTML");
  assert.equal(html.text, "<i>peluk</i>\nhai &lt;3");
  await sock.sendMessage("42@telegram", { text: "*rusak*", roleplay: true });
  const last = calls.filter((c) => c.method === "sendMessage").pop().body;
  assert.deepEqual(last, { chat_id: "42", text: "*rusak*" });
  sock.ev.on("connection.update", () => {});
  sock.end();
});

test("Telegram italic formatting from the user becomes *narration*", () => {
  const { italicEntitiesToNarration } = require("../services/telegram-adapter");
  const text = "meluk kamu lagi masak apa?";
  assert.equal(italicEntitiesToNarration(text, [{ type: "italic", offset: 0, length: 10 }]), "*meluk kamu* lagi masak apa?");
  assert.equal(italicEntitiesToNarration("halo 😘 senyum", [{ type: "italic", offset: 8, length: 6 }]), "halo 😘 *senyum*");
  assert.equal(italicEntitiesToNarration("tebal", [{ type: "bold", offset: 0, length: 5 }]), "tebal");
  const msg = updateToBaileysMessage({ message: { chat: { id: 1, type: "private" }, from: {}, message_id: 1, date: 1,
    text: "peluk hai", entities: [{ type: "italic", offset: 0, length: 5 }] } });
  assert.equal(msg.message.conversation, "*peluk* hai");
});
