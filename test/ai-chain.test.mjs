// Gemini modell-láncolás: költség szerinti sorrend, kihagyás nem elérhető/hibás modellnél, háttérfeladat.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
Object.assign(process.env, { BLOBS_LOCAL_DIR: mkdtempSync(join(tmpdir(), 'ai-')), APP_PASSWORD: 'teszt-jelszo', SESSION_SECRET: 'x'.repeat(40), GEMINI_API_KEY: 'k-teszt' });
const calls = []; let worker;
const LISTED = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-4-hydrogen', 'gemini-2.5-flash'];
globalThis.fetch = async (url, opt = {}) => {
  url = String(url);
  if (url.includes('ai-worker-background')) { await worker(new Request('https://x.test/w', opt)); return new Response(null, { status: 202 }); }
  assert.ok(url.startsWith('https://generativelanguage.googleapis.com/v1beta/'), url);
  if (url.includes('/models?') && (opt.headers?.['x-goog-api-key'] || '').startsWith('rossz')) return Response.json({ error: { message: 'API key not valid. Please pass a valid API key.' } }, { status: 400 });
  if (url.includes('/models?')) return Response.json({ models: LISTED.map(m => ({ name: 'models/' + m, supportedGenerationMethods: ['generateContent'] })) });
  const m = url.match(/models\/([^:]+):generateContent/)[1]; calls.push(m);
  if (m === 'gemini-3.8-flash') return Response.json({ error: { message: 'Quota exceeded' } }, { status: 429 });
  return Response.json({ candidates: [{ content: { parts: [{ text: 'gondolat', thought: true }, { text: JSON.stringify({ osszegzes: 'ok', elteresek: [] }) }] } }] });
};
const { modelOrder, generate } = await import('../netlify/functions/lib/gemini.mjs');
assert.deepEqual(modelOrder(), ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.8-flash', 'gemini-3.6-flash']);
const r = await generate('k', {});
assert.equal(r.model, 'gemini-3.6-flash'); assert.deepEqual(calls, ['gemini-3.8-flash', 'gemini-3.6-flash']);
console.log('✓ sorrend: 3.5 Flash-Lite (nem listázott, kihagyva) → 3.8 Flash (429) → 3.6 Flash válaszol');

process.env.GEMINI_MODELS = 'gemini-3.8-flash, gemini-4-hydrogen';
assert.deepEqual(modelOrder(), ['gemini-3.8-flash', 'gemini-4-hydrogen']); delete process.env.GEMINI_MODELS;
process.env.GEMINI_MODEL = 'gemini-3.8-flash'; assert.equal(modelOrder()[0], 'gemini-3.8-flash'); delete process.env.GEMINI_MODEL;
process.env.GEMINI_MODEL = 'gemini-2.5-flash'; assert.equal(modelOrder()[0], 'gemini-3.5-flash-lite'); delete process.env.GEMINI_MODEL;
console.log('✓ GEMINI_MODELS és GEMINI_MODEL felülírás; elavult gemini-2.5-flash figyelmen kívül');

worker = (await import('../netlify/functions/ai-worker-background.mjs')).default;
const ai = (await import('../netlify/functions/api-ai.mjs')).default;
const login = (await import('../netlify/functions/api-login.mjs')).default;
const lr = await login(new Request('https://x.test/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: 'teszt-jelszo' }) }));
const H = { cookie: lr.headers.get('set-cookie').split(';')[0], 'content-type': 'application/json' };
const chk = await (await ai(new Request('https://x.test/api/gemini-check', { method: 'POST', headers: H, body: '{}' }))).json();
assert.equal(chk.state, 'érvényes'); assert.equal(chk.order.find(o => o.model === 'gemini-3.5-flash-lite').available, false);
console.log('✓ kulcsellenőrzés: sorrend és elérhetőség');
const st = await ai(new Request('https://x.test/api/ai-evaluate', { method: 'POST', headers: H, body: JSON.stringify({ prompt: 'p', input: {} }) }));
assert.equal(st.status, 202); const { jobId } = await st.json();
const job = await (await ai(new Request('https://x.test/api/ai-job?id=' + jobId, { headers: H }))).json();
assert.equal(job.status, 'kész'); assert.equal(job.model, 'gemini-3.6-flash'); assert.equal(job.result.osszegzes, 'ok'); assert.equal(job.input, undefined);
console.log('✓ háttérfeladat: indítás, lekérdezés, eredmény');
{ process.env.GEMINI_API_KEY = '"rossz-kulcs"';
  const c1 = await (await ai(new Request('https://x.test/api/gemini-check', { method: 'POST', headers: H, body: JSON.stringify({ key: 'jo-kulcs' }) }))).json();
  assert.equal(c1.typed.state, 'érvényes'); assert.equal(c1.server.state, 'érvénytelen'); assert.equal(c1.server.src, 'netlify');
  const bad = await ai(new Request('https://x.test/api/gemini-key', { method: 'POST', headers: H, body: JSON.stringify({ key: 'rossz-2' }) })); assert.equal(bad.status, 400);
  const sv = await (await ai(new Request('https://x.test/api/gemini-key', { method: 'POST', headers: H, body: JSON.stringify({ key: 'jo-kulcs' }) }))).json(); assert.equal(sv.ok, true);
  const c2 = await (await ai(new Request('https://x.test/api/gemini-check', { method: 'POST', headers: H, body: '{}' }))).json(); assert.equal(c2.server.state, 'érvényes'); assert.equal(c2.server.src, 'felület');
  { const g = await import('../netlify/functions/lib/gemini.mjs'); const f0 = globalThis.fetch; let n = 0;
  globalThis.fetch = async u => { if (String(u).includes(':generateContent')) { n++; return Response.json({ error: { message: 'Your prepayment credits are depleted. Please go to AI Studio' } }, { status: 429 }); } return f0(u); };
  await assert.rejects(g.generate('k', {}, { order: ['a', 'b', 'c'] }), /előre fizetett kerete elfogyott/); assert.equal(n, 1, 'keret-hiba után nem próbál tovább'); globalThis.fetch = f0; }
console.log('✓ Gemini-kulcs: beírt és szerveroldali kulcs külön ellenőrzése, érvényes kulcs mentése titkosítva'); }
