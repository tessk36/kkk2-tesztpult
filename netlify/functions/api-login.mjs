import { checkPassword, issue, clear, json } from './lib/auth.mjs';
import { log } from './lib/log.mjs';
export default async (req) => {
  if (new URL(req.url).pathname.endsWith('/logout')) return json({ ok: true }, 200, { 'set-cookie': clear() });
  if (req.method !== 'POST') return json({ error: 'POST kell.' }, 405);
  let body = {}; try { body = await req.json(); } catch {}
  try {
    if (!checkPassword(body.password)) { await new Promise(r => setTimeout(r, 800)); await log('Sikertelen belépési kísérlet'); return json({ error: 'Hibás jelszó.' }, 401); }
    await log('Belépés a tesztpultba'); return json({ ok: true }, 200, { 'set-cookie': issue() });
  } catch (e) { return json({ error: e.message }, 500); }
};
export const config = { path: ['/api/login', '/api/logout'] };
