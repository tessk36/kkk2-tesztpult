// Háttér-beküldő: egy futás tételeit sorban beküldi. 15 perces korlát: ha kifut, újraindítja magát.
import { isInternal } from './lib/auth.mjs';
import { getRun, saveRun, setUpload } from './lib/runs.mjs';
import { store, getJSON } from './lib/store.mjs';
import { sendOne } from './lib/send.mjs';
import { triggerWorker } from './lib/trigger.mjs';
import { log } from './lib/log.mjs';
import { env } from './lib/config.mjs';
const BUDGET_MS = 13 * 60e3;
export default async (req) => {
  if (!isInternal(req)) return new Response('Tiltott', { status: 403 });
  const { runId } = await req.json().catch(() => ({}));
  const run = await getRun(runId); if (!run || run.status === 'leállítva' || run.status === 'kész') return;
  const t0 = Date.now(); const s = store(); const gap = +env('SEND_GAP_MS', 400);
  run.status = 'fut'; await saveRun(run);
  for (let i = 0; i < run.items.length; i++) {
    if (await getJSON(`ru/${runId}/${String(i).padStart(6, '0')}`)) continue;                 // már elküldve
    if ((await getRun(runId))?.status === 'leállítva') return;
    if (Date.now() - t0 > BUDGET_MS) { await triggerWorker(new URL(req.url).origin, runId); return; }
    const it = run.items[i];
    const xml = await s.get(`xml/${runId}/${String(i).padStart(6, '0')}`);
    const r = await sendOne(xml, { allowInvalid: it.allowInvalid, asUser: it.asUser, tag: `T${(i % 4) + 1}` });
    await setUpload(runId, i, { at: Date.now(), ...r });
    if (r.upload?.statusId === 507) { run.status = 'leállítva: 507 (tesztzár)'; await saveRun(run); return; }
    if (r.code === 'NETWORK' || r.code === 'AUTH') { run.status = `megszakadt: ${r.error}`; await saveRun(run); await log(`Futás megszakadt  ${runId}  ${r.error}`); return; }
    await new Promise(res => setTimeout(res, gap));
  }
  run.status = 'elküldve'; await saveRun(run); await log(`Futás elküldve  ${runId}  ${run.items.length} tétel`);
};
