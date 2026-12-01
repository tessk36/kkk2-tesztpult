// Beállítások környezeti változókból. Titok (jelszó, kulcs) soha nem kerül válaszba vagy naplóba.
export const TEST_ENDPOINT = 'https://kkk.nav.gov.hu/teszt/2/ws/users/messagehandler.asmx';
export const CHANNELS = { AES: 'http://vam.gov.hu/AES', AIS: 'http://vam.gov.hu/AIS', EVAM: 'http://vam.gov.hu/EVAM' };
export const USER_AGENT = 'KKK2-eVAM-TesztPult/0.1 (Netlify; teszt UAT)';

// Minden csatorna a 106064-es felhasználóval megy (a robot user_test beállítása szerint).
const DEFAULT_PROFILES = [
  { ch: 'AES', msg: 'CC515C', user: '106064', eori: 'HU0001087662' },
  { ch: 'AES', msg: 'CC615C', user: '106064', eori: 'HU0001087662' },
  { ch: 'AIS', msg: 'CC415, CC446, CCH07', user: '106064', eori: 'HU0001087662' },
  { ch: 'EVAM', msg: 'IM415, IM483', user: '106064', eori: 'HU0001087662' },
];

export function env(name, def = undefined) {
  const v = (globalThis.Netlify?.env?.get?.(name)) ?? process.env[name];
  return v === undefined || v === '' ? def : v;
}

// Profilok: a felületen mentett lista (Blobs: cfg/profiles) az elsődleges; ha nincs, a KKK2_PROFILES változó, végül az alapértelmezés.
// Jelszó: a felületen beállított (titkosítva tárolt) az elsődleges; ha nincs, a KKK2_PASS_<felhasználó> környezeti változó.
export function envProfiles() {
  const raw = env('KKK2_PROFILES');
  if (raw) { try { return JSON.parse(raw); } catch { throw new Error('A KKK2_PROFILES nem érvényes JSON.'); } }
  return DEFAULT_PROFILES;
}
export async function profiles() {
  const { getJSON } = await import('./store.mjs'); const { hasStoredPassword } = await import('./secrets.mjs');
  const saved = await getJSON('cfg/profiles');
  const list = Array.isArray(saved) && saved.length ? saved : envProfiles();
  const out = [];
  for (const p of list) { const st = await hasStoredPassword(p.user); out.push({ ...p, pw: st || !!env(`KKK2_PASS_${p.user}`), pwSrc: st ? 'felület' : env(`KKK2_PASS_${p.user}`) ? 'netlify' : null, src: saved ? 'felület' : env('KKK2_PROFILES') ? 'netlify' : 'alap' }); }
  return out;
}
export async function password(user) {
  const { storedPassword } = await import('./secrets.mjs');
  return (await storedPassword(user)) || env(`KKK2_PASS_${user}`);
}

// Tesztzár: csak a NAV ügyfél-tesztkörnyezet egyetlen címe engedélyezett.
export function endpoint() {
  const e = env('KKK2_ENDPOINT', TEST_ENDPOINT);
  if (e !== TEST_ENDPOINT) throw new Error(`Tesztzár: a KKK2_ENDPOINT csak ${TEST_ENDPOINT} lehet.`);
  return e;
}

// Gemini-kulcs: a felületen mentett (titkosított) az elsődleges, utána a GEMINI_API_KEY (idézőjelek, szóközök levágva).
export const cleanKey = k => String(k || '').trim().replace(/^["']|["']$/g, '').trim();
export async function geminiKey() {
  const { getSecret } = await import('./secrets.mjs');
  const s = await getSecret('gemini'); if (s) return { key: s, src: 'felület' };
  const e = cleanKey(env('GEMINI_API_KEY')); return e ? { key: e, src: 'netlify' } : { key: null, src: null };
}
