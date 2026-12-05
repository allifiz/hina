// Roleplay formatting: Hina writes narration (actions, feelings, scenery)
// between single asterisks, e.g. "*nyender ke bahu kamu* kamu capek ya?".
// The stored/neutral form keeps the asterisks; each platform renders it as italics.

// A narration span: *...* on one line, not "**bold**", not empty, not "* list".
const NARRATION = /(^|[^*\w])\*(?!\s)([^*\n]+?)(?<!\s)\*(?![*\w])/g;

function escapeHtml(text) {
  return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function hasNarration(text) {
  NARRATION.lastIndex = 0;
  return NARRATION.test(String(text || ""));
}

// WhatsApp: *x* is bold there, _x_ is italic.
function toWhatsApp(text) {
  return String(text ?? "").replace(NARRATION, (_, before, body) => `${before}_${body}_`);
}

// Telegram (parse_mode HTML): escape everything, then italicise narration.
function toTelegramHtml(text) {
  return escapeHtml(String(text ?? "")).replace(NARRATION, (_, before, body) => `${before}<i>${body}</i>`);
}

// Spoken parts only, for text-to-speech.
function stripNarration(text) {
  return String(text ?? "")
    .replace(NARRATION, (_, before) => before)
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

// Narration parts only, joined as one italic-ready line ("*a* *b*").
function extractNarration(text) {
  const parts = [];
  String(text ?? "").replace(NARRATION, (_, before, body) => {
    parts.push(`*${body}*`);
    return "";
  });
  return parts.join(" ");
}

module.exports = { toWhatsApp, toTelegramHtml, stripNarration, extractNarration, hasNarration, escapeHtml };
