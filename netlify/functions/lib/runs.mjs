// Futások tárolása. A futás leírója nem változik; a beküldés eredménye és a válaszok külön kulcsokon
// vannak (ru/…, rr/…), így a háttér-beküldő és a letöltő nem írja felül egymást.
import { getJSON, setJSON, store, list } from './store.mjs';
import { parseResponse } from './responses.mjs';
import { summary, recordMessage } from './messages.mjs';
import { recordResponse } from './clients.mjs';

export async function getRun(id) { return getJSON(`runs/${id}`); }
export async function saveRun(run) { run.updatedAt = Date.now(); return setJSON(`runs/${run.id}`, run); }

// Az első előfordulás nyer: szándékos ismétlésnél (NEG-01: azonos GUID, NEG-09: azonos LRN) a válasz az eredeti tételhez tartozik.
export async function indexItem(runId, idx, item) {
  const g = `idx/guid/${item.guid.toLowerCase()}`;
  const cur = await getJSON(g); if (!cur || cur.runId !== runId) await setJSON(g, { runId, idx });
  if (item.lrn) { const l = `idx/lrn/${item.lrn}`; const c2 = await getJSON(l); if (!c2 || c2.runId !== runId) await setJSON(l, { runId, idx }); }
}
export const setUpload = (runId, idx, u) => setJSON(`ru/${runId}/${String(idx).padStart(6, '0')}`, u);

export async function attachResponse(raw, user, channel) {
  const r = parseResponse(raw.xml);
  Object.assign(r, { downloadedAt: Date.now(), navId: raw.id, user, channel });
  let ref = r.relatesTo && await getJSON(`idx/guid/${r.relatesTo}`);
  if (!ref && r.lrn) ref = await getJSON(`idx/lrn/${r.lrn}`);
  if (!ref && r.mrn) ref = await getJSON(`idx/mrn/${r.mrn}`);
  const rawKey = `raw/${ref ? ref.runId : '_unmatched'}/${raw.id}`;
  await store().set(rawKey, raw.xml);
  try { if ((r.errors || []).length || /^(CC528C|CC529C|CC428|CC429|IM428|IM429)$/.test(r.type || '')) await recordResponse(r); } catch (_) {}
  if (!ref) { await setJSON(`unmatched/${raw.id}`, r); await recordMessage(summary(r, { matched: false, rawKey })); return { matched: false, r }; }
  { const run = await getRun(ref.runId); const it = run?.items?.[ref.idx] || {};
    await recordMessage(summary(r, { matched: true, rawKey, runId: ref.runId, idx: ref.idx, caseId: it.caseId || '', sentGuid: (it.guid || '').toLowerCase(), runLabel: run?.label || '' })); }
  if (r.mrn) await setJSON(`idx/mrn/${r.mrn}`, ref);
  await setJSON(`rr/${ref.runId}/${String(ref.idx).padStart(6, '0')}/${raw.id}`, r);
  if (['CC460', 'CC403', 'CC560C', 'IM482', 'IMH06', 'CCH19'].includes(r.type)) {
    const run = await getRun(ref.runId); const it = run?.items?.[ref.idx] || {};
    await setJSON(`inbox/${raw.id}`, { ...r, runId: ref.runId, idx: ref.idx, caseId: it.caseId, lrn: it.lrn || r.lrn, status: r.type === 'CCH19' ? 'tudomásul' : 'vár' });
  }
  return { matched: true, r };
}

// A futás teljes képe: tételek + beküldési eredmény + válaszok.
export async function runView(id) {
  const run = await getRun(id); if (!run) return null;
  const s = store();
  const ups = {}; for (const k of await list(`ru/${id}/`)) ups[+k.split('/')[2]] = await s.get(k, { type: 'json' });
  const resp = {}; for (const k of await list(`rr/${id}/`)) { const i = +k.split('/')[2]; (resp[i] = resp[i] || []).push(await s.get(k, { type: 'json' })); }
  return { ...run, items: run.items.map((it, i) => ({ caseId: it.caseId, guid: it.guid, lrn: it.lrn, user: it.user, channel: it.channel, upload: ups[i] || null, responses: (resp[i] || []).sort((a, b) => a.downloadedAt - b.downloadedAt) })) };
}

export async function listRuns(limit = 30) {
  const keys = (await list('runs/')).sort().reverse().slice(0, limit);
  const out = []; for (const k of keys) { const r = await getJSON(k); if (r) out.push({ id: r.id, label: r.label, createdAt: r.createdAt, status: r.status, n: r.items.length }); }
  return out.sort((a, b) => b.createdAt - a.createdAt);
}
