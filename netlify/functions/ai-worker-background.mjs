// Háttérben futó Gemini-hívás: erősség szerinti modell-láncolás, az eredmény a Blobs-ba kerül (aj/<id>).
import { isInternal } from './lib/auth.mjs';
import { env, geminiKey } from './lib/config.mjs';
import { getJSON, setJSON } from './lib/store.mjs';
import { generate } from './lib/gemini.mjs';
import { log } from './lib/log.mjs';

export function buildBody(kind, b) {
  if (kind === 'ai-evaluate') return {
    systemInstruction: { parts: [{ text: String(b.prompt || '').slice(0, 8000) }] },
    contents: [{ role: 'user', parts: [{ text: JSON.stringify(b.input || {}).slice(0, 200000) }] }],
    generationConfig: { responseMimeType: 'application/json', ...(b.schema ? { responseSchema: b.schema } : {}), temperature: 0.2 },
  };
  const parts = [{ text: String(b.prompt || '').slice(0, 30000) }];
  if (b.data && b.mime) parts.push({ inline_data: { mime_type: b.mime, data: b.data } });
  return { contents: [{ role: 'user', parts }], generationConfig: { responseMimeType: 'application/json', temperature: b.mode === 'generate' ? 0.7 : 0 } };
}

export default async (req) => {
  if (!isInternal(req)) return new Response('Tiltott', { status: 403 });
  const { id } = await req.json().catch(() => ({}));
  const job = await getJSON('aj/' + id); if (!job || job.status !== 'fut') return;
  const b = job.input || {};
  try {
    const order = b.model ? [b.model] : null;              // a felületen kézzel választott modell felülírja a sorrendet
    const r = await generate((await geminiKey()).key, buildBody(job.kind, b), { order: order || undefined, perModelMs: +env('GEMINI_TIMEOUT_MS', 180e3) });
    let result = r.json;
    if (job.kind === 'ai-evaluate' && (typeof result.osszegzes !== 'string' || !Array.isArray(result.elteresek))) throw Object.assign(new Error('A válasz nem felel meg a sémának.'), { attempts: r.attempts });
    await setJSON('aj/' + id, { id, kind: job.kind, status: 'kész', model: r.model, skipped: r.attempts, result, doneAt: Date.now() });
    await log(`AI ${job.kind === 'ai-evaluate' ? 'értékelés' : 'számla'}  modell=${r.model}${r.attempts.length ? '  kihagyva=' + r.attempts.map(a => a.model).join(',') : ''}`);
  } catch (e) {
    await setJSON('aj/' + id, { id, kind: job.kind, status: 'hiba', error: e.message, skipped: e.attempts || [], doneAt: Date.now() });
    await log(`AI hiba  ${e.message.slice(0, 300)}`);
  }
};
