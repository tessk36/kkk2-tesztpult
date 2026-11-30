// Ütemezett regressziós futás és terheléses teszt beállítása.
import { guard, json } from './lib/auth.mjs';
import { getJSON, setJSON, list, store, rid } from './lib/store.mjs';
import { makeTemplate } from './lib/template.mjs';
import { log } from './lib/log.mjs';
const LOAD_MAX = 500000;
export default async (req) => {
  const g = guard(req); if (g) return g;
  const url = new URL(req.url); const kind = url.pathname.split('/')[2]; const id = url.pathname.split('/')[3];
  if (kind === 'schedule') {
    if (req.method === 'GET') return json(await getJSON('schedule', { enabled: false }));
    const b = await req.json().catch(() => ({}));
    const days = (b.days || []).map(Number).filter(d => d >= 0 && d <= 6);
    if (b.enabled && (!days.length || !/^\d{2}:\d{2}$/.test(b.time || '') || ![10, 100].includes(+b.n) || !Array.isArray(b.cases) || !b.cases.length)) return json({ error: 'Nap(ok), időpont (óó:pp), 10 vagy 100 eset és a tesztesetek XML-je kell.' }, 400);
    const sch = { enabled: !!b.enabled, days, time: b.time, n: +b.n || 100, cases: (b.cases || []).map(c => ({ caseId: c.caseId, tpl: makeTemplate(c.xml), allowInvalid: !!c.allowInvalid, asUser: c.asUser || null })), lastRunDay: null, updatedAt: Date.now() };
    await setJSON('schedule', sch); await log(`Ütemezés mentve  ${sch.enabled ? sch.days.join(',') + ' ' + sch.time + ' ' + sch.n + ' eset' : 'kikapcsolva'}`);
    return json({ ...sch, cases: sch.cases.length });
  }
  if (kind === 'load') {
    if (req.method === 'GET') { const ks = await list('load/'); const out = []; for (const k of ks) { const j = await getJSON(k); if (j) out.push({ ...j, tpl: undefined }); } return json({ jobs: out }); }
    if (req.method === 'DELETE' && id) { const j = await getJSON(`load/${id}`); if (!j) return json({ error: 'Nincs ilyen feladat.' }, 404); j.status = 'leállítva'; await setJSON(`load/${id}`, j); await log(`Terheléses teszt leállítva  ${id}`); return json({ ok: true }); }
    const b = await req.json().catch(() => ({}));
    const n = +b.n, every = +b.every, batch = +b.batch;
    if (!b.xml || !(n >= 1 && n <= LOAD_MAX) || !(every >= 1 && every <= 1440) || !(batch >= 1 && batch <= 1000)) return json({ error: `Darabszám 1–${LOAD_MAX}, gyakoriság 1–1440 perc, kötegméret 1–1000 kell, és egy XML.` }, 400);
    const job = { id: rid(), caseId: b.caseId || 'TERHELES', tpl: makeTemplate(b.xml), total: n, batch, every, sent: 0, runs: [], status: 'fut', nextAt: Date.now(), createdAt: Date.now() };
    await setJSON(`load/${job.id}`, job); await log(`Terheléses teszt indítva  ${job.id}  ${n} db, ${batch}/köteg, ${every} percenként`);
    return json({ ...job, tpl: undefined }, 201);
  }
  return json({ error: 'Ismeretlen.' }, 404);
};
export const config = { path: ['/api/schedule', '/api/load', '/api/load/:id'] };
