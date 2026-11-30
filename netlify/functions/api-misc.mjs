// Napló, Teendők (válaszra váró NAV-üzenetek), ellenőri döntések.
import { guard, json } from './lib/auth.mjs';
import { readLog, stamp, log } from './lib/log.mjs';
import { getJSON, setJSON, list, store } from './lib/store.mjs';
import { env } from './lib/config.mjs';
export default async (req) => {
  const g = guard(req); if (g) return g;
  const url = new URL(req.url); const part = url.pathname.split('/')[2]; const id = url.pathname.split('/')[3];
  if (part === 'log') { const day = url.searchParams.get('day') || stamp().slice(0, 11).replace(/\./g, '').trim(); if (!/^\d{8}$/.test(day)) return json({ error: 'A nap formátuma ÉÉÉÉHHNN.' }, 400); return json({ day, lines: await readLog(day) }); }
  if (part === 'inbox') {
    if (req.method === 'GET') { const out = []; for (const k of (await list('inbox/')).slice(-200)) { const j = await getJSON(k); if (j) out.push({ key: k.split('/')[1], ...j }); } return json({ items: out.sort((a, b) => b.downloadedAt - a.downloadedAt) }); }
    const j = await getJSON(`inbox/${id}`); if (!j) return json({ error: 'Nincs ilyen tétel.' }, 404);
    const b = await req.json().catch(() => ({})); j.status = String(b.status || j.status).slice(0, 40); j.replyRunId = b.replyRunId || j.replyRunId; await setJSON(`inbox/${id}`, j); return json(j);
  }
  if (part === 'reviews') {
    const runId = url.searchParams.get('runId'); if (!runId) return json({ error: 'runId kell.' }, 400);
    if (req.method === 'GET') return json(await getJSON(`reviews/${runId}`, {}));
    const b = await req.json().catch(() => ({}));
    const ok = ['vizsg', 'hibas', 'rendben', 'elvaras'].includes(b.res) && b.caseId && b.who && (b.res === 'vizsg' || String(b.ind || '').trim().length >= 10);
    if (!ok) return json({ error: 'Eset, eredmény, ellenőr neve és legalább egy mondatos indoklás kötelező.' }, 400);
    const all = await getJSON(`reviews/${runId}`, {}); all[b.caseId] = { res: b.res, who: String(b.who).slice(0, 80), ind: String(b.ind || '').slice(0, 2000), at: stamp() };
    await setJSON(`reviews/${runId}`, all); await log(`[ELLENŐR] ${runId} ${b.caseId} ${b.res} ${all[b.caseId].who}`); return json(all);
  }
  if (part === 'unmatched') {
    // A tesztpulthoz nem köthető, letöltött (a NAV-nál már törölt) üzenetek exportja lapozva, hogy átadhatók legyenek.
    const keys = (await list('unmatched/')).sort(); const off = Math.max(0, +url.searchParams.get('offset') || 0); const lim = Math.min(200, Math.max(1, +url.searchParams.get('limit') || 100));
    const items = []; for (const k of keys.slice(off, off + lim)) { const id = k.slice('unmatched/'.length); const m = await getJSON(k) || {}; items.push({ navId: id, channel: m.channel, type: m.type, relatesTo: m.relatesTo, lrn: m.lrn, mrn: m.mrn, downloadedAt: m.downloadedAt, xml: await store().get(`raw/_unmatched/${id}`) }); }
    const a = await getJSON('poll/active');
    return json({ total: keys.length, offset: off, items, poll: { mode: env('POLL_MODE') === 'always' ? 'mindig' : 'csak saját beküldés után', activeUntil: a?.until || null } });
  }
  return json({ error: 'Ismeretlen.' }, 404);
};
export const config = { path: ['/api/log', '/api/inbox', '/api/inbox/:id', '/api/reviews', '/api/unmatched'] };
