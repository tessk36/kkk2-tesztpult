// Ötpercenként: esedékes ütemezett regresszió és terheléses kötegek elindítása.
import { getJSON, setJSON, list } from './lib/store.mjs';
import { fill } from './lib/template.mjs';
import { createRun, stepJob } from './lib/load.mjs';
import { log, stamp } from './lib/log.mjs';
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
  for (const k of await list('load/')) await stepJob(k, now).catch(e => log(`Terheléses teszt hiba  ${k}  ${e.message}`));
};
export const config = { schedule: '*/5 * * * *' };
