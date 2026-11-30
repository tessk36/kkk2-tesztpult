// Egyetlen XML azonnali beküldése ("Küldés most", Teendők-válasz). A válaszokat a letöltő rendeli hozzá.
import { guard, json } from './lib/auth.mjs';
import { sendOne } from './lib/send.mjs';
import { saveRun, indexItem, setUpload } from './lib/runs.mjs';
import { rid } from './lib/store.mjs';
import { header } from './lib/envelope.mjs';
export default async (req) => {
  const g = guard(req); if (g) return g;
  try { return await handle(req); } catch (e) { return json({ error: 'A beküldés nem sikerült: ' + e.message }, 500); }
};
async function handle(req) {
  const b = await req.json().catch(() => ({}));
  if (!b.xml) return json({ error: 'Hiányzik az XML.' }, 400);
  const h = header(b.xml);
  const lrn = (b.xml.match(/<(?:\w+:)?LRN>([^<]+)</) || [])[1] || '';
  const run = { id: rid(), label: b.label || 'Küldés most', kind: 'single', createdAt: Date.now(), status: 'kész', items: [{ caseId: b.caseId || 'EGYEDI', guid: h.messageId, lrn, user: h.from.replace('user:', ''), channel: h.to, expect: b.expect || null }] };
  await saveRun(run); await indexItem(run.id, 0, run.items[0]);
  const r = await sendOne(b.xml, { allowInvalid: !!b.allowInvalid, asUser: b.asUser || null });
  await setUpload(run.id, 0, { at: Date.now(), ...r });
  return json({ runId: run.id, ...r }, r.ok ? 200 : 422);
}
export const config = { path: '/api/send', method: 'POST' };
