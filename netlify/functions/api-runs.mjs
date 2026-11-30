// Futások: létrehozás (a tételek XML-jével), lista, részletek. A beküldést a háttérfüggvény végzi.
import { guard, json } from './lib/auth.mjs';
import { saveRun, indexItem, runView, listRuns, getRun } from './lib/runs.mjs';
import { rid, store } from './lib/store.mjs';
import { header } from './lib/envelope.mjs';
import { triggerWorker } from './lib/trigger.mjs';
import { log } from './lib/log.mjs';
const MAX_ITEMS = 1000;
export default async (req) => {
  const g = guard(req); if (g) return g;
  const url = new URL(req.url); const id = url.pathname.split('/')[3];
  if (req.method === 'GET') return id ? (await runView(id).then(v => v ? json(v) : json({ error: 'Nincs ilyen futás.' }, 404))) : json({ runs: await listRuns() });
  if (req.method === 'DELETE' && id) { const r = await getRun(id); if (!r) return json({ error: 'Nincs ilyen futás.' }, 404); r.status = 'leállítva'; await saveRun(r); await log(`Futás leállítva  ${id}`); return json({ ok: true }); }
  if (req.method !== 'POST') return json({ error: 'Nem támogatott.' }, 405);
  const b = await req.json().catch(() => ({}));
  const items = Array.isArray(b.items) ? b.items : [];
  if (!items.length || items.length > MAX_ITEMS) return json({ error: `1–${MAX_ITEMS} tétel adható meg egy futásban; nagyobb terheléshez a terheléses teszt való.` }, 400);
  const run = { id: rid(), label: b.label || 'Regressziós futás', kind: b.kind || 'regression', createdAt: Date.now(), status: 'sorban', items: [] };
  const s = store();
  for (const [i, it] of items.entries()) {
    const h = header(it.xml || '');
    if (!h.messageId) return json({ error: `A(z) ${i + 1}. tételben nincs MessageID.` }, 400);
    run.items.push({ caseId: it.caseId, guid: h.messageId, lrn: it.lrn || '', user: h.from.replace('user:', ''), channel: h.to, allowInvalid: !!it.allowInvalid, asUser: it.asUser || null, resendOf: it.resendOf ?? null });
    await s.set(`xml/${run.id}/${String(i).padStart(6, '0')}`, it.xml);
  }
  await saveRun(run);
  for (const [i, it] of run.items.entries()) await indexItem(run.id, i, it);
  await log(`Futás létrehozva  ${run.id}  ${run.label}  ${run.items.length} tétel`);
  const st = await triggerWorker(url.origin, run.id);
  return json({ runId: run.id, worker: st }, 201);
};
export const config = { path: ['/api/runs', '/api/runs/:id'] };
