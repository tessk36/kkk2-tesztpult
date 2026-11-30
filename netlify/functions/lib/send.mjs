// Egy XML beküldése: tesztzár, profil, XSD-kapu, Upload. A 507-es hiba azonnal leállítja a futást.
import { resolveProfile } from './envelope.mjs';
import { profiles } from './config.mjs';
import { validate } from './xsd.mjs';
import { upload } from './kkk2.mjs';
import { log } from './log.mjs';

export async function sendOne(xml, { allowInvalid = false, asUser = null, tag = 'T1' } = {}) {
  const pr = resolveProfile(xml);
  let user = pr.user;
  if (asUser) {                                   // szándékos From-eltérés (NEG-02): más profillal hitelesít
    const p = profiles().find(x => x.user === asUser);
    if (!p || !p.pw) return { ok: false, stage: 'profil', error: `A megadott hitelesítő profil nincs beállítva: user:${asUser}.` };
    user = asUser;
  } else if (pr.error) return { ok: false, stage: 'profil', error: pr.error };
  const v = await validate(xml);
  if (!v.valid && !allowInvalid) return { ok: false, stage: 'xsd', error: 'XSD-hiba, a beküldés nem ment el.', errors: v.errors.slice(0, 20), message: v.message };
  let u; try { u = await upload(user, xml, tag); } catch (e) { return { ok: false, stage: 'upload', error: e.message, code: e.code }; }
  if (u.statusId === 507) await log('[TESZTZÁR] 507-es hiba: éles felhasználó a teszten vagy fordítva. A futás leáll.');
  return { ok: u.ok, stage: 'upload', upload: u, xsd: { valid: v.valid, message: v.message } };
}
