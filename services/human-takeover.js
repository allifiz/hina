const fs = require("node:fs");
const path = require("node:path");

function normalizeJid(value) {
  const m = /^(\d+)(?::\d+)?@(s\.whatsapp\.net|lid)$/.exec(String(value || ""));
  return m ? m[1] + "@" + m[2] : null;
}

function createTakeover(file) {
  let state = {};
  let syncedPhones = new Set();
  try { state = JSON.parse(fs.readFileSync(file, "utf8")); }
  catch (e) { if (e.code !== "ENOENT") throw e; }
  if (!state || typeof state !== "object" || Array.isArray(state) || Object.entries(state).some(([p,a])=>!/^628\d{7,12}$/.test(p)||!Array.isArray(a)||!a.includes(p+"@s.whatsapp.net")||a.some(j=>normalizeJid(j)!==j))) throw Error("Invalid takeover state");
  const ids = () => new Set([...Object.values(state).flat(), ...[...syncedPhones].map(phone=>phone+"@s.whatsapp.net")]);
  const status = phone => Object.hasOwn(state, phone) || syncedPhones.has(phone);
  const setSyncedPhone = (phone, enabled) => {
    if (!/^628\d{7,12}$/.test(phone)) throw Error("Invalid mobile number");
    syncedPhones = new Set(syncedPhones);
    if(enabled) syncedPhones.add(phone); else syncedPhones.delete(phone);
    return status(phone);
  };
  const replaceSyncedPhones = phones => {
    if(!Array.isArray(phones)||phones.some(phone=>!/^628\d{7,12}$/.test(phone)))throw Error("Invalid synced phones");
    syncedPhones = new Set(phones);
  };
  function set(phone, enabled, aliases = []) {
    if (!/^628\d{7,12}$/.test(phone)) throw Error("Invalid mobile number");
    const next = {...state};
    if (enabled) next[phone] = [...new Set([phone+"@s.whatsapp.net", ...aliases.map(normalizeJid).filter(Boolean), ...(state[phone] || [])])];
    else delete next[phone];
    fs.mkdirSync(path.dirname(file), {recursive:true, mode:0o700});
    const temp = file + ".tmp";
    fs.writeFileSync(temp, JSON.stringify(next), {mode:0o600});
    fs.renameSync(temp, file);
    state = next;
    return status(phone);
  }
  async function blocked(sock, ...values) {
    const known = ids();
    if (!known.size) return false;
    const aliases = values.map(normalizeJid).filter(Boolean);
    const pn = aliases.find(j => j.endsWith("@s.whatsapp.net"));
    const lid = aliases.find(j => j.endsWith("@lid"));
    const remember = (phoneJid, lidJid) => {
      if(!phoneJid||!lidJid)return;
      const phone = phoneJid.split("@")[0];
      if(Object.hasOwn(state,phone)&&!state[phone].includes(lidJid)){
        try{set(phone,true,[lidJid]);}catch{}
      }
    };
    if (aliases.some(j => known.has(j))) {remember(pn,lid);return true;}
    if (pn) return false;
    for (const lid of aliases.filter(j => j.endsWith("@lid"))) {
      try {
        const pn = normalizeJid(await sock.signalRepository?.lidMapping?.getPNForLID(lid));
        if (pn) {const hit=ids().has(pn)||ids().has(lid);if(hit)remember(pn,lid);return hit;}
      } catch {}
      // Never let an unresolved LID bypass a takeover. Other known PN contacts work normally.
      return syncedPhones.size>0 || Object.values(state).some(list=>!list.some(j=>j.endsWith("@lid")));
    }
    return false;
  }
  return {set, status, blocked, setSyncedPhone, replaceSyncedPhones};
}
module.exports = {createTakeover, normalizeJid};
