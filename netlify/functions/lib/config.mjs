// Beállítások környezeti változókból. Titok (jelszó, kulcs) soha nem kerül válaszba vagy naplóba.
export const TEST_ENDPOINT = 'https://kkk.nav.gov.hu/teszt/2/ws/users/messagehandler.asmx';
export const CHANNELS = { AES: 'http://vam.gov.hu/AES', AIS: 'http://vam.gov.hu/AIS', EVAM: 'http://vam.gov.hu/EVAM' };
export const USER_AGENT = 'KKK2-vamos-tesztpult/0.1 (Netlify; teszt UAT)';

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

export function profiles() {
  let list = DEFAULT_PROFILES;
  const raw = env('KKK2_PROFILES');
  if (raw) { try { list = JSON.parse(raw); } catch { throw new Error('A KKK2_PROFILES nem érvényes JSON.'); } }
  return list.map(p => ({ ...p, pw: !!env(`KKK2_PASS_${p.user}`) }));
}

export function password(user) { return env(`KKK2_PASS_${user}`); }

// Tesztzár: csak a NAV ügyfél-tesztkörnyezet egyetlen címe engedélyezett.
export function endpoint() {
  const e = env('KKK2_ENDPOINT', TEST_ENDPOINT);
  if (e !== TEST_ENDPOINT) throw new Error(`Tesztzár: a KKK2_ENDPOINT csak ${TEST_ENDPOINT} lehet.`);
  return e;
}
