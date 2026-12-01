// Terheléses teszt: kötegek indítása (ütemezőből és indításkor azonnal).
import { getJSON, setJSON, list, store, rid } from './store.mjs';
import { fill } from './template.mjs';
import { saveRun, indexItem } from './runs.mjs';
import { header } from './envelope.mjs';
import { triggerWorker } from './trigger.mjs';
import { log } from './log.mjs';

export async function createRun(label, kind, entries) {
  const run = { id: rid(), label, kind, createdAt: Date.now(), status: 'sorban', items: [] }; const s = store();
  for (const [i, e] of entries.entries()) { const h = header(e.xml); run.items.push({ caseId: e.caseId, guid: h.messageId, lrn: e.lrn, user: h.from.replace('user:', ''), channel: h.to, allowInvalid: e.allowInvalid, asUser: e.asUser }); await s.set(`xml/${run.id}/${String(i).padStart(6, '0')}`, e.xml); }
  await saveRun(run); for (const [i, it] of run.items.entries()) await indexItem(run.id, i, it);
  await triggerWorker(null, run.id); return run.id;
}

// Sablononkénti darabszám: ha van count, az; különben az arány (weight) szerinti szétosztás.
export function counts(tpls, total) {
  if (tpls.every(t => Number.isInteger(t.count))) return tpls.map(t => t.count);
  const ws = tpls.map(t => Math.max(1, t.weight || 1)), C = ws.reduce((a, b) => a + b, 0);
  const full = Math.floor(total / C), rest = total % C; let acc = 0;
  return ws.map(w => { const extra = Math.max(0, Math.min(w, rest - acc)); acc += w; return full * w + extra; });
}
// Egyenletes keverés: mindig az a sablon jön, amelyik a legjobban le van maradva a saját arányától.
export function pick(tpls, cnt, total, k) {
  let best = -1, bd = -Infinity;
  tpls.forEach((t, i) => { if ((t.sent || 0) >= cnt[i]) return; const d = cnt[i] * (k + 1) / total - (t.sent || 0); if (d > bd + 1e-9) { bd = d; best = i; } });
  return best;
}
// Globálisan egyedi sorszám a LRN-hez és UCR-hez (a kötegek és a tesztek között sem ismétlődik).
async function reserve(m) { const c = (await getJSON('cnt/load')) || { next: 1 }; const base = c.next; c.next += m; await setJSON('cnt/load', c); return base; }

// Egy terheléses feladat léptetése: vészfék-ellenőrzés, majd a következő köteg indítása, ha esedékes.
export async function stepJob(k, now = new Date()) {
  const j = await getJSON(k); if (!j || j.status !== 'fut' || j.nextAt > Date.now()) return null;
  const last = j.runs[j.runs.length - 1];
  if (last && j.brake < 100) {
    const ups = []; for (const kk of await list(`ru/${last}/`)) ups.push(await getJSON(kk));
    const done = ups.filter(Boolean); const err = done.filter(u => u.error || ((u.upload?.statusId ?? 0) !== 0)).length;
    if (done.length && err * 100 / done.length > j.brake) { j.status = `vészfék: ${Math.round(err * 100 / done.length)}% beküldési hiba az előző kötegben (küszöb ${j.brake}%)`; await setJSON(k, j); await log(`Terheléses teszt vészfék  ${j.id}  ${j.status}`); return j; }
  }
  const tpls = j.tpls || [{ caseId: j.caseId, name: j.caseId, tpl: j.tpl, weight: 1, sent: j.sent }];
  const cnt = counts(tpls, j.total);
  const m = Math.min(j.batch, j.total - j.sent); const base = await reserve(m); const entries = [];
  for (let i = 0; i < m; i++) { const ti = pick(tpls, cnt, j.total, j.sent + i); if (ti < 0) break; const t = tpls[ti]; const f = fill(t.tpl, j.sent + i, now, base + i); t.sent = (t.sent || 0) + 1; entries.push({ caseId: t.caseId, xml: f.xml, lrn: f.lrn }); }
  if (j.tpls) j.tpls = tpls;
  const id = await createRun(`Terheléses teszt ${j.id} · köteg ${j.runs.length + 1}`, 'load', entries);
  j.sent += entries.length; j.runs.push(id); j.nextAt = Date.now() + j.every * 60e3 - 30e3; if (j.sent >= j.total) j.status = 'kész';
  await setJSON(k, j); return j;
}
