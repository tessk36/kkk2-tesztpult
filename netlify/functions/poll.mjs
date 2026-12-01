// Percenkénti letöltés minden profil csatornájáról. Üres letöltés után 60 mp várakozás (KKK2-szabály).
// Közös postafiók védelme: csak akkor tölt le (és töröl), ha a tesztpult az utóbbi POLL_WINDOW_H órában küldött üzenetet,
// mert a letöltött üzenet a NAV-nál törlődik, így a robot vagy más felhasználó elől is eltűnne. POLL_MODE=always: mindig letölt.
import { profiles } from './lib/config.mjs';
import { download, remove } from './lib/kkk2.mjs';
import { attachResponse } from './lib/runs.mjs';
import { getJSON, setJSON } from './lib/store.mjs';
import { env } from './lib/config.mjs';
import { CHANNELS } from './lib/config.mjs';
import { log } from './lib/log.mjs';
export async function pollActive() {
  if (env('POLL_MODE') === 'always') return true;
  const a = await getJSON('poll/active');
  return !!(a && a.until > Date.now());
}
export default async () => {
  if (!(await pollActive())) return;                                       // nincs saját beküldés: a postafiókhoz nem nyúlunk
  const t0 = Date.now();
  const pairs = [...new Map((await profiles()).filter(p => p.pw).map(p => [`${p.user}|${p.ch}`, p])).values()];
  for (const p of pairs) {
    if (Date.now() - t0 > 22000) break;                                    // ütemezett függvény: 30 mp-es korlát
    const key = `poll/${p.user}-${p.ch}`; const st = await getJSON(key, {});
    if (st.emptyAt && Date.now() - st.emptyAt < 61000) continue;
    try {
      const r = await download(p.user, CHANNELS[p.ch], 50);
      if (r.status.id === 506) { await setJSON(key, { emptyAt: Date.now() }); continue; }
      if (!r.messages.length) { await setJSON(key, { emptyAt: Date.now() }); continue; }
      const done = [];
      for (const m of r.messages) {
        try {
          const a = await attachResponse(m, p.user, CHANNELS[p.ch]); done.push(m.id);
          if (a.matched) { const x = a.r; await log(`[DL] Válasz  ${x.type || '?'}  RelatesTo=${(x.relatesTo || '').toUpperCase() || '—'}${x.lrn ? '  LRN=' + x.lrn : ''}${x.mrn ? '  MRN=' + x.mrn : ''}${x.errors.length ? '  hiba: ' + x.errors.slice(0, 4).join('; ') : ''}`); }
        } catch (e) { await log(`[DL] Feldolgozási hiba  ${m.id}  ${e.message}`); }
      }
      await remove(p.user, done);
      await setJSON(key, { lastAt: Date.now(), n: done.length });
    } catch (e) { await log(`[DL] Letöltési hiba  user:${p.user}  ${p.ch}  ${e.message}`); }
  }
};
export const config = { schedule: '* * * * *' };
