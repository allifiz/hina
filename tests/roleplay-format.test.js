const test = require("node:test");
const assert = require("node:assert/strict");
const { toWhatsApp, toTelegramHtml, stripNarration, extractNarration } = require("../services/roleplay-format");
const { cleanBotReply } = require("../utils");
const { getHinaPersona } = require("../services/persona");

const reply = "*nyender ke bahu kamu*\niya sayang, aku di sini. *senyum kecil*";

test("narration renders as italics on each platform", () => {
  assert.equal(toWhatsApp(reply), "_nyender ke bahu kamu_\niya sayang, aku di sini. _senyum kecil_");
  assert.equal(toTelegramHtml(reply), "<i>nyender ke bahu kamu</i>\niya sayang, aku di sini. <i>senyum kecil</i>");
  assert.equal(toTelegramHtml("a < b & *c*"), "a &lt; b &amp; <i>c</i>");
});

test("math, bold and bullets are not mistaken for narration", () => {
  assert.equal(toWhatsApp("2*3*4 = 24"), "2*3*4 = 24");
  assert.equal(toWhatsApp("**tebal**"), "**tebal**");
  assert.equal(toWhatsApp("* item satu"), "* item satu");
});

test("voice replies speak only dialogue", () => {
  assert.equal(stripNarration(reply), "iya sayang, aku di sini.");
  assert.equal(extractNarration(reply), "*nyender ke bahu kamu* *senyum kecil*");
  assert.equal(stripNarration("*cuma narasi*"), "");
});

test("cleanBotReply keeps narration and line breaks", () => {
  assert.equal(cleanBotReply(reply + " [mood:senang]"), reply);
});

test("owner gets the wife roleplay; other contacts never see the owner's name", () => {
  const base = { currentMood: "ceria", userEmotion: "netral", userIntent: "ngobrol", timeContext: "malam",
    relationshipState: { stage: "normal", tensionLevel: 0 }, profile: { intimacy: 9 } };
  const owner = getHinaPersona({ ...base, userName: "Allif", isCreator: true, relationshipMode: "owner" });
  assert.match(owner, /Hina adalah ISTRI dari "Allif"/);
  assert.match(owner, /FORMAT ROLEPLAY/);
  assert.match(owner, /BUKAN asisten/);
  const other = getHinaPersona({ ...base, userName: "Rani", isCreator: false, relationshipMode: "regular_user" });
  assert.match(other, /sudah menikah dengan owner/);
  assert.doesNotMatch(other, /ISTRI dari/);
  assert.match(other, /FORMAT ROLEPLAY/);
});

test("mood tag is read even when narration follows it", () => {
  const { extractMoodAndCleanReply } = require("../utils");
  const r = extractMoodAndCleanReply("iya sayang, sini. [mood:senang]\n*senyum kecil sambil narik tangan kamu*");
  assert.equal(r.mood, "senang");
  assert.equal(r.moodMissing, undefined);
  assert.equal(r.reply, "iya sayang, sini.\n*senyum kecil sambil narik tangan kamu*");
  assert.equal(extractMoodAndCleanReply("*peluk* [mood:malu] hehe").mood, "malu");
  assert.equal(extractMoodAndCleanReply("tanpa tag").moodMissing, true);
});
