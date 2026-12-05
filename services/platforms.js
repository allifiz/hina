// Which chat platforms this process runs. BOT_PLATFORM accepts one name,
// a comma-separated list ("whatsapp,telegram"), or "both"/"all".
const KNOWN = ["whatsapp", "telegram"];
const ALIASES = { wa: "whatsapp", tg: "telegram", tele: "telegram" };

function parsePlatforms(value) {
  const raw = String(value || "").trim().toLowerCase();
  if (!raw) return ["whatsapp"];
  if (raw === "both" || raw === "all") return [...KNOWN];
  const picked = raw
    .split(/[\s,+]+/)
    .map((name) => ALIASES[name] || name)
    .filter((name) => KNOWN.includes(name));
  const unique = KNOWN.filter((name) => picked.includes(name));
  return unique.length ? unique : ["whatsapp"];
}

module.exports = { parsePlatforms, KNOWN_PLATFORMS: KNOWN };
