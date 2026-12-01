// Bejövő üzenetek: napok listája, egy nap üzenetei szűrve és összesítve, nyers XML, valamint a korábbi letöltések utólagos felvétele.
import { guard, json } from './lib/auth.mjs';
import { getJSON, list, store } from './lib/store.mjs';
import { days, readDay, recordMany, summary } from './lib/messages.mjs';
import { getRun } from './lib/runs.mjs';

export default async (req) => {
  const g = guard(req); if (g) return g;
  const url = new URL(req.url); const sp = url.searchParams; const part = url.pathname.split('/')[3] || '';
  if (part === 'raw') {
    const key = sp.get('key') || '';
    if (!/^raw\/[\w-]+\/[\w.:-]+$/.test(key)) return json({ error: 'Érvénytelen kulcs.' }, 400);
    const x = await store().get(key); if (x == null) return json({ error: 'Nincs meg a nyers üzenet.' }, 404);
    return new Response(x, { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'no-store' } });
  }
  if (part === 'backfill' && req.method === 'POST') {
    // A napi nyilvántartás előtti letöltések felvétele, időkerettel (a hívó addig ismétli, amíg van hátra).
    const t0 = Date.now(); const known = new Set();
    for (const d of await days()) for (const x of await readDay(d)) known.add(x.navId);
    const todo = [];
    for (const k of await list('unmatched/')) { const id = k.slice('unmatched/'.length); if (!known.has(id)) todo.push({ k, id, matched: false }); }
    for (const k of await list('rr/')) { const [, runId, idx, id] = k.split('/'); if (id && !known.has(id)) todo.push({ k, id, matched: true, runId, idx: +idx }); }
    const batch = []; const runs = {};
    for (const t of todo) {
      if (Date.now() - t0 > 7000) break;
      const r = await getJSON(t.k); if (!r) continue;
      if (t.matched) { const run = runs[t.runId] ??= await getRun(t.runId); const it = run?.items?.[t.idx] || {};
        batch.push(summary({ ...r, navId: t.id }, { matched: true, rawKey: `raw/${t.runId}/${t.id}`, runId: t.runId, idx: t.idx, caseId: it.caseId || '', sentGuid: (it.guid || '').toLowerCase(), runLabel: run?.label || '' })); }
      else batch.push(summary({ ...r, navId: t.id }, { matched: false, rawKey: `raw/_unmatched/${t.id}` }));
      if (batch.length >= 200) { await recordMany(batch.splice(0)); }
    }
    if (batch.length) await recordMany(batch);
    const after = new Set(); for (const d of await days()) for (const x of await readDay(d)) after.add(x.navId);
    return json({ done: todo.filter(t => after.has(t.id)).length, left: todo.filter(t => !after.has(t.id)).length });
  }
  // Lista: ?day=ÉÉÉÉHHNN (alap: legutóbbi nap), szűrők: channel, type, matched (1/0), q (GUID, LRN, MRN, hiba)
  const all = await days();
  const day = sp.get('day') || all[0] || '';
  if (day && day !== 'all' && !/^\d{8}$/.test(day)) return json({ error: 'A nap formátuma ÉÉÉÉHHNN vagy all.' }, 400);
  // day=all: az utolsó 31 nap együtt (pl. egy GUID összes válaszához, akkor is, ha napokon át jöttek)
  const raw = day === 'all' ? (await Promise.all(all.slice(0, 31).map(readDay))).flat() : day ? await readDay(day) : [];
  const ch = sp.get('channel') || '', ty = sp.get('type') || '', m = sp.get('matched') || '', q = (sp.get('q') || '').trim().toLowerCase();
  const items = raw.filter(x => (!ch || x.channel === ch) && (!ty || x.type === ty) && (!m || String(x.matched ? 1 : 0) === m)
    && (!q || [x.relatesTo, x.sentGuid, x.messageId, x.lrn, x.mrn, x.caseId, x.navId, ...(x.errors || [])].some(v => String(v || '').toLowerCase().includes(q))))
    .sort((a, b) => b.at - a.at);
  const agg = {}; for (const x of items) { const k = `${x.channel}|${x.type}`; const a = agg[k] ??= { channel: x.channel, type: x.type, n: 0, own: 0, errors: 0 }; a.n++; if (x.matched) a.own++; if ((x.errors || []).length) a.errors++; }
  const types = [...new Set(raw.map(x => x.type))].sort(), channels = [...new Set(raw.map(x => x.channel))].sort();
  const unindexed = (await list('unmatched/')).length + (await list('rr/')).length - (await Promise.all(all.map(readDay))).reduce((s, a) => s + a.length, 0);
  const lim = Math.min(20000, Math.max(1, +sp.get('limit') || 1000));
  return json({ days: all, day, total: raw.length, count: items.length, limit: lim, items: items.slice(0, lim), summary: Object.values(agg).sort((a, b) => b.n - a.n), types, channels, unindexed: Math.max(0, unindexed) });
};
export const config = { path: ['/api/messages', '/api/messages/raw', '/api/messages/backfill'], method: ['GET', 'POST'] };
