// Ötpercenként: esedékes ütemezett regresszió és terheléses kötegek elindítása.
import { getJSON, setJSON, list, store, rid } from './lib/store.mjs';
import { fill } from './lib/template.mjs';
import { saveRun, indexItem } from './lib/runs.mjs';
import { header } from './lib/envelope.mjs';
import { triggerWorker } from './lib/trigger.mjs';
import { log, stamp } from './lib/log.mjs';
async function createRun(label, kind, entries) {
  const run = { id: rid(), label, kind, createdAt: Date.now(), status: 'sorban', items: [] }; const s = store();
  for (const [i, e] of entries.entries()) { const h = header(e.xml); run.items.push({ caseId: e.caseId, guid: h.messageId, lrn: e.lrn, user: h.from.replace('user:', ''), channel: h.to, allowInvalid: e.allowInvalid, asUser: e.asUser }); await s.set(`xml/${run.id}/${String(i).padStart(6, '0')}`, e.xml); }
  await saveRun(run); for (const [i, it] of run.items.entries()) await indexItem(run.id, i, it);
  await triggerWorker(null, run.id); return run.id;
}
export default async () => {
  const now = new Date(); const local = stamp(now);                       // "ÉÉÉÉ.HH.NN. óó:pp:mm" budapesti idő
  const day = local.slice(0, 11); const hm = local.slice(12, 17);
  const dow = new Date(local.slice(0, 10).replace(/\./g, '-') + 'T12:00:00Z').getUTCDay();
  const sch = await getJSON('schedule');
  if (sch?.enabled && sch.days.includes(dow) && hm >= sch.time && sch.lastRunDay !== day) {
    const entries = []; for (let i = 0; i < sch.n; i++) { const c = sch.cases[i % sch.cases.length]; const f = fill(c.tpl, i, now); entries.push({ caseId: c.caseId, xml: f.xml, lrn: f.lrn, allowInvalid: c.allowInvalid, asUser: c.asUser }); }
    sch.lastRunDay = day; await setJSON('schedule', sch);
    const id = await createRun(`Ütemezett regressziós futás ${day}`, 'regression', entries); await log(`Ütemezett futás indítva  ${id}  ${sch.n} eset`);
  }
  for (const k of await list('load/')) {
    const j = await getJSON(k); if (!j || j.status !== 'fut' || j.nextAt > Date.now()) continue;
    const m = Math.min(j.batch, j.total - j.sent); const entries = [];
    for (let i = 0; i < m; i++) { const f = fill(j.tpl, j.sent + i, now); entries.push({ caseId: j.caseId, xml: f.xml, lrn: f.lrn }); }
    const id = await createRun(`Terheléses teszt ${j.id} · köteg ${j.runs.length + 1}`, 'load', entries);
    j.sent += m; j.runs.push(id); j.nextAt = Date.now() + j.every * 60e3; if (j.sent >= j.total) j.status = 'kész';
    await setJSON(k, j);
  }
};
export const config = { schedule: '*/5 * * * *' };
