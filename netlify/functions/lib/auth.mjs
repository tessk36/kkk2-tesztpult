// Egyszerű belépés: APP_PASSWORD + aláírt, HttpOnly süti. A függvények mind ellenőrzik.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from './config.mjs';
const COOKIE = 'tp_session';
const secret = () => { const s = env('SESSION_SECRET'); if (!s || s.length < 32) throw new Error('A SESSION_SECRET hiányzik vagy rövidebb 32 karakternél.'); return s; };
const sign = v => createHmac('sha256', secret()).update(v).digest('base64url');
export function issue(hours = 12) { const exp = String(Date.now() + hours * 3600e3); return `${COOKIE}=${exp}.${sign(exp)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${hours * 3600}`; }
export function clear() { return `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`; }
export function checkPassword(p) {
  const want = env('APP_PASSWORD'); if (!want) throw new Error('Az APP_PASSWORD nincs beállítva.');
  const a = Buffer.from(String(p || '')), b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}
export function authed(req) {
  const c = (req.headers.get('cookie') || '').split(/;\s*/).find(x => x.startsWith(COOKIE + '='));
  if (!c) return false;
  const [exp, sig] = c.slice(COOKIE.length + 1).split('.');
  if (!exp || !sig || +exp < Date.now()) return false;
  const want = sign(exp); return want.length === sig.length && timingSafeEqual(Buffer.from(want), Buffer.from(sig));
}
export const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
export function guard(req) { try { return authed(req) ? null : json({ error: 'Bejelentkezés szükséges.' }, 401); } catch (e) { return json({ error: e.message }, 500); } }
// Belső hívás (háttérfüggvény, ütemező) aláírása.
export const internalToken = () => sign('internal');
export const isInternal = req => { try { const t = req.headers.get('x-internal') || ''; const w = internalToken(); return t.length === w.length && timingSafeEqual(Buffer.from(t), Buffer.from(w)); } catch { return false; } };
