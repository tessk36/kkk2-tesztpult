// Bejövő NAV-üzenetek napi nyilvántartása (msgday/<ÉÉÉÉHHNN>): egy kulcs naponta, így a lekérdezés gyors.
// Minden letöltött üzenet ide kerül (a tesztpulthoz tartozó és a nem saját is); a nyers XML a raw/… kulcson marad.
import { getJSON, setJSON, list } from './store.mjs';
import { stamp } from './log.mjs';
export const dayOf = ts => stamp(new Date(ts || Date.now())).slice(0, 11).replace(/\./g, '').trim();

export function summary(r, extra = {}) {
  return {
    navId: r.navId, at: r.downloadedAt || Date.now(), channel: r.channel || '', user: r.user || '',
    type: r.type || '', msgType: r.msgType || '', relatesTo: r.relatesTo || '', messageId: r.messageId || '',
    lrn: r.lrn || '', mrn: r.mrn || '', errors: (r.errors || []).slice(0, 20), amounts: r.amounts || {}, docs: (r.docs || []).slice(0, 20), notification: r.notification ?? null,
    ...extra,
  };
}

// Egy napra több üzenet: egy olvasás, egy írás.
export async function recordMany(items) {
  const byDay = {};
  for (const it of items) (byDay[dayOf(it.at)] = byDay[dayOf(it.at)] || []).push(it);
  for (const [day, arr] of Object.entries(byDay)) {
    const cur = await getJSON(`msgday/${day}`, []); const have = new Set(cur.map(x => x.navId));
    for (const it of arr) if (!have.has(it.navId)) { cur.push(it); have.add(it.navId); }
    await setJSON(`msgday/${day}`, cur);
  }
}
export const recordMessage = it => recordMany([it]);

export async function days() {
  return (await list('msgday/')).map(k => k.slice('msgday/'.length)).filter(d => /^\d{8}$/.test(d)).sort().reverse();
}
export const readDay = day => getJSON(`msgday/${day}`, []);
