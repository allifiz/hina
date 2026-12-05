const test = require("node:test");
const assert = require("node:assert/strict");

// These tests inspect instructions only. They never call an AI provider.
process.env.LOCAL_MODEL_ENABLED = "false";
process.env.NINEROUTER_API_KEY = "unit-test-only";
const { getHinaPersona, getHinaReplyStyle } = require("../services/persona");

const base = {
  currentMood: "ceria",
  userName: "Teman",
  isCreator: false,
  userEmotion: "netral",
  userIntent: "ngobrol",
  timeContext: "malam",
  relationshipMode: "regular_user",
  relationshipState: { stage: "normal", tensionLevel: 0, speechStyle: "aku-kamu" },
  relationshipContext: "Normal.",
  profile: { intimacy: 3, adultMode: false },
};

test("playful messages use a teasing, informal response style", () => {
  assert.equal(getHinaReplyStyle("helo cantik", "ngobrol", "netral"), "playful");
  const prompt = getHinaPersona({ ...base, userText: "helo cantik" });
  assert.match(prompt, /Nuansa pesan: playful/);
  assert.match(prompt, /CONTOH GAYA/);
  assert.match(prompt, /bukan customer service/i);
  assert.doesNotMatch(prompt, /\/no_think\b/);
});

test("supportive mode has priority over playful keywords when someone is upset", () => {
  assert.equal(getHinaReplyStyle("capek banget haha", "curhat", "capek"), "supportive");
  assert.match(getHinaPersona({ ...base, userEmotion: "sedih", userIntent: "curhat", userText: "aku sedih" }), /Nuansa pesan: supportive/);
});

test("news and short replies get different tone guidance", () => {
  assert.equal(getHinaReplyStyle("berita hari ini", "live_info", "netral"), "informative");
  assert.equal(getHinaReplyStyle("halo", "short_reply", "netral"), "brief");
});

test("mood and relationship controls remain present and output tag goes at the end", () => {
  const prompt = getHinaPersona({
    ...base,
    userText: "aku kesel sama kamu",
    relationshipState: { stage: "cold", tensionLevel: 50, speechStyle: "mixed" },
  });
  assert.match(prompt, /Self-respect: cold \(50\/100\)/);
  assert.match(prompt, /"lu\/gua"/);
  assert.match(prompt, /Di AKHIR balasan, tambahkan satu tag mood/);
  assert.match(prompt, /\[REMINDER: hari \| jam \| pesan\]/);
});

test("job rejection is treated as emotional, not ordinary small talk", () => {
  const { detectIntent, detectUserEmotion } = require("../services/persona");
  const text = "aku baru ditolak kerja, padahal udah berharap banget";
  assert.equal(detectIntent(text), "curhat");
  assert.equal(detectUserEmotion(text), "sedih");
  assert.equal(getHinaReplyStyle(text, detectIntent(text), detectUserEmotion(text)), "supportive");
});

test("light teasing is playful while angry complaints should not be", () => {
  assert.equal(getHinaReplyStyle("ih kamu tuh nyebelin banget tau ga", "ngobrol", "netral"), "playful");
  assert.equal(getHinaReplyStyle("kamu nyebelin", "ngobrol", "marah"), "conversational");
});

test("owner does not get a default kak address", () => {
  const prompt = getHinaPersona({ ...base, userName: "Allif", isCreator: true, relationshipMode: "owner" });
  assert.match(prompt, /jangan panggil "kak" atau "kakak"/);
  assert.match(prompt, /Harap|sudah berharap|harapan yang tidak terwujud|kasian banget/i);
});

test("persona guards against fabricated details and awkward thanks for teasing", () => {
  const { detectIntent, detectUserEmotion } = require("../services/persona");
  const text = "aku baru ditolak kerja padahal udah berharap banget";
  const supportive = getHinaPersona({
    ...base,
    userEmotion: detectUserEmotion(text),
    userIntent: detectIntent(text),
    userText: text,
  });
  assert.match(supportive, /Jangan mengarang lama waktu/);
  assert.match(supportive, /durasi, usaha orang lain/);

  const playful = getHinaPersona({
    ...base,
    userText: "ih kamu tuh nyebelin banget tau ga",
  });
  assert.match(playful, /jangan justru berterima kasih karena bikin orang kesal/);
  assert.match(playful, /maksimal satu pertanyaan lanjutan/);
});

test("owner-only clingy personality is contextual and absent from other contacts", () => {
  const owner = getHinaPersona({ ...base, isCreator: true, relationshipMode: "owner", userText: "kangen" });
  const stranger = getHinaPersona({ ...base, isCreator: false, userText: "kangen" });
  assert.match(owner, /KHUSUS OWNER: tingkatkan karakter clingy/);
  assert.doesNotMatch(stranger, /KHUSUS OWNER: tingkatkan karakter clingy/);
  assert.match(stranger, /Mode dewasa khusus owner; untuk kontak ini NONAKTIF/);
});

test("owner adult style requires owner and age verification", () => {
  const adult = { ...base, isCreator: true, relationshipMode: "owner", profile: { intimacy: 8, adultMode: true, ageVerified18Plus: true, flirtLevel: 3 } };
  const { getAdultContext, isAdultActive } = require("../services/persona");
  assert.match(getHinaPersona({ ...adult, userText: "godain aku" }), /Mode dewasa owner AKTIF level 3\/4/);
  assert.match(getAdultContext(adult.profile, true), /MODE DEWASA KHUSUS OWNER AKTIF/);
  assert.match(getAdultContext(adult.profile, true), /bahasa lebih berani/);
  assert.equal(isAdultActive(adult.profile, true), true);
  assert.equal(isAdultActive(adult.profile, false), false);
  assert.equal(isAdultActive({ ...adult.profile, adultMode: false }, true), false);
  assert.equal(isAdultActive({ ...adult.profile, ageVerified18Plus: false }, true), false);
  assert.doesNotMatch(getAdultContext(adult.profile, false), /MODE DEWASA KHUSUS OWNER AKTIF/);
  assert.doesNotMatch(getHinaPersona({ ...adult, isCreator: false }), /Mode dewasa owner AKTIF/);
});

test("adult mode commands may only change owner profile settings", () => {
  const { applyAdultModeCommand } = require("../services/database");
  const other = { adultMode: false, ageVerified18Plus: false, flirtLevel: 0 };
  applyAdultModeCommand(other, "/adult on", false);
  assert.deepEqual(other, { adultMode: false, ageVerified18Plus: false, flirtLevel: 0 });
  const owner = { adultMode: false, ageVerified18Plus: false, flirtLevel: 0 };
  applyAdultModeCommand(owner, "/adult on", true);
  applyAdultModeCommand(owner, "/adult level 3", true);
  assert.deepEqual(owner, { adultMode: true, ageVerified18Plus: true, flirtLevel: 3 });
  applyAdultModeCommand(owner, "/adult off", true);
  assert.equal(owner.adultMode, false);
});

test("adult mode is explicit at level 3 but keeps hard limits on minors and real people", () => {
  const adult = { ...base, isCreator: true, relationshipMode: "owner", profile: { intimacy: 8, adultMode: true, ageVerified18Plus: true, flirtLevel: 3 } };
  const prompt = require("../services/persona").getAdultContext(adult.profile, true);
  assert.match(prompt, /eksplisit penuh tanpa sensor/);
  assert.match(prompt, /Jangan melompati adegan/);
  assert.match(prompt, /DILARANG keras melibatkan anak atau remaja di bawah 18 tahun/);
  assert.match(prompt, /orang nyata yang bisa dikenali/);
  assert.doesNotMatch(prompt, /boleh melibatkan karakter di bawah umur/);
  assert.doesNotMatch(prompt, /non-grafis/);
});

test("adult-mode models are tried first only while adult mode is active", () => {
  const code = `
    process.env.NINEROUTER_API_KEY="x"; process.env.NINEROUTER_ADULT_MODELS="spicy-a,spicy-b";
    process.env.NINEROUTER_PRIMARY_MODEL="normal-a"; process.env.NINEROUTER_FALLBACK_MODELS="normal-b"; process.env.LOCAL_MODEL_ENABLED="false";
    const { getProviderCandidatesForRoute } = require("./services/ai");
    const first = (adult) => getProviderCandidatesForRoute("ninerouter", "hai", "ngobrol", "netral", { adult })[0].models[0];
    console.log(JSON.stringify([first(true), first(false)]));
  `;
  const out = require("node:child_process").execFileSync(process.execPath, ["-e", code], { cwd: require("node:path").join(__dirname, ".."), env: { PATH: process.env.PATH } }).toString().trim();
  assert.deepEqual(JSON.parse(out.split("\n").pop()), ["spicy-a", "normal-a"]);
});

test("full persona and the adult block reach the model, with the adult block last", () => {
  const { composeCognitiveContext } = require("../services/unified-cognition");
  const { getAdultContext } = require("../services/persona");
  const profile = { intimacy: 9, adultMode: true, ageVerified18Plus: true, flirtLevel: 3 };
  const persona = getHinaPersona({ ...base, isCreator: true, userName: "Allif", relationshipMode: "owner", profile, userText: "sini" });
  const adult = getAdultContext(profile, true);
  const prompt = composeCognitiveContext({ adult, persona, life: "l".repeat(20000), chatMemory: "m".repeat(5000) });
  assert.match(prompt, /FORMAT ROLEPLAY/);
  assert.match(prompt, /FORMAT OUTPUT/);
  const { MOOD_REMINDER } = require("../services/unified-cognition");
  assert.ok(prompt.trimEnd().endsWith(adult.trimEnd() + "\n\n" + MOOD_REMINDER), "adult block, then the mood reminder, close the prompt");
  assert.doesNotMatch(prompt.slice(0, prompt.indexOf("MODE DEWASA KHUSUS")), /bagian konteks dipersingkat\][\s\S]*PERAN UTAMA/);
});

test("level 4 adds hardcore play with a safeword and keeps the hard limits", () => {
  const { getAdultContext, MAX_ADULT_LEVEL } = require("../services/persona");
  const { applyAdultModeCommand } = require("../services/database");
  assert.equal(MAX_ADULT_LEVEL, 4);
  const owner = { adultMode: false, ageVerified18Plus: false, flirtLevel: 0 };
  applyAdultModeCommand(owner, "/adult on", true);
  applyAdultModeCommand(owner, "/adult level 4", true);
  assert.equal(owner.flirtLevel, 4);
  const hard = getAdultContext(owner, true);
  assert.match(hard, /HARDCORE \(LEVEL 4\)/);
  assert.match(hard, /BDSM/);
  assert.match(hard, /Ronde panjang/);
  assert.match(hard, /Kata aman: "merah"/);
  assert.match(hard, /tidak ada luka serius/);
  assert.match(hard, /DILARANG keras melibatkan anak/);
  assert.doesNotMatch(getAdultContext({ ...owner, flirtLevel: 3 }, true), /HARDCORE \(LEVEL 4\)/);
});

test("persona asks for informal Indonesian and bans regional-language words", () => {
  const p = getHinaPersona({ ...base, userText: "halo" });
  assert.match(p, /JANGAN memakai kata bahasa daerah/);
  assert.doesNotMatch(p, /sisipkan Sunda/);
});
