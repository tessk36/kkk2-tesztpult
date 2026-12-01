// KKK2-jelszavak titkosított tárolása (AES-256-GCM; a kulcs a SESSION_SECRET-ből származik).
// A jelszó soha nem kerül vissza a felületre, naplóba vagy válaszba: csak az látszik, hogy be van-e állítva.
import { createHash, createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { getJSON, setJSON } from './store.mjs';
import { env } from './config.mjs';
const key = () => { const s = env('SESSION_SECRET'); if (!s || s.length < 32) throw new Error('A SESSION_SECRET hiányzik vagy rövid; jelszó nem menthető.'); return createHash('sha256').update(s + ':kkk2-jelszo-v1').digest(); };
const k = user => `cfg/pass/${user}`;
export async function setStoredPassword(user, pw) {
  if (!pw) { await setJSON(k(user), { deleted: true, at: Date.now() }); return; }
  const iv = randomBytes(12); const c = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([c.update(String(pw), 'utf8'), c.final()]);
  await setJSON(k(user), { v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64'), at: Date.now() });
}
export async function storedPassword(user) {
  const r = await getJSON(k(user)); if (!r || r.deleted || !r.data) return null;
  try { const d = createDecipheriv('aes-256-gcm', key(), Buffer.from(r.iv, 'base64')); d.setAuthTag(Buffer.from(r.tag, 'base64')); return Buffer.concat([d.update(Buffer.from(r.data, 'base64')), d.final()]).toString('utf8'); }
  catch { return null; }                                                     // pl. megváltozott a SESSION_SECRET
}
export async function hasStoredPassword(user) { return !!(await storedPassword(user)); }

// Általános titkok (pl. Gemini-kulcs) ugyanazzal a titkosítással.
export async function setSecret(name, val) { await setStoredPassword('__' + name, val); }
export async function getSecret(name) { return storedPassword('__' + name); }
