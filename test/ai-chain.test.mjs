// Gemini modell-láncolás: erősség szerinti sorrend, kihagyás nem elérhető/hibás modellnél, háttérfeladat.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
Object.assign(process.env, { BLOBS_LOCAL_DIR: mkdtempSync(join(tmpdir(), 'ai-')), APP_PASSWORD: 'teszt-jelszo', SESSION_SECRET: 'x'.repeat(40), GEMINI_API_KEY: 'k-teszt' });
const calls = []; let worker;
const LISTED = ['gemini-4-carbon', 'gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-2.5-flash'];
globalThis.fetch = async (url, opt = {}) => {
  url = String(url);
  if (url.includes('ai-worker-background')) { await worker(new Request('https://x.test/w', opt)); return new Response(null, { status: 202 }); }
  assert.ok(url.startsWith('https://generativelanguage.googleapis.com/v1beta/'), url);
  if (url.includes('/models?')) return Response.json({ models: LISTED.map(m => ({ name: 'models/' + m, supportedGenerationMethods: ['generateContent'] })) });
  const m = url.match(/models\/([^:]+):generateContent/)[1]; calls.push(m);
  if (m === 'gemini-4-carbon') return Response.json({ error: { message: 'Quota exceeded' } }, { status: 429 });
  return Response.json({ candidates: [{ content: { parts: [{ text: 'gondolat', thought: true }, { text: JSON.stringify({ osszegzes: 'ok', elteresek: [] }) }] } }] });
};
const { modelOrder, generate } = await import('../netlify/functions/lib/gemini.mjs');
assert.deepEqual(modelOrder().slice(0, 4), ['gemini-4-neon', 'gemini-4-carbon', 'gemini-4-hydrogen', 'gemini-4-argon']);
const r = await generate('k', {});
assert.equal(r.model, 'gemini-4-hydrogen'); assert.deepEqual(calls, ['gemini-4-carbon', 'gemini-4-hydrogen']);
console.log('✓ sorrend: Neon (nem listázott, kihagyva) → Carbon (429) → Hydrogen válaszol');

process.env.GEMINI_MODELS = 'gemini-3.8-flash, gemini-4-hydrogen';
assert.deepEqual(modelOrder(), ['gemini-3.8-flash', 'gemini-4-hydrogen']); delete process.env.GEMINI_MODELS;
process.env.GEMINI_MODEL = 'gemini-3.8-flash'; assert.equal(modelOrder()[0], 'gemini-3.8-flash'); delete process.env.GEMINI_MODEL;
process.env.GEMINI_MODEL = 'gemini-2.5-flash'; assert.equal(modelOrder()[0], 'gemini-4-neon'); delete process.env.GEMINI_MODEL;
console.log('✓ GEMINI_MODELS és GEMINI_MODEL felülírás; elavult gemini-2.5-flash figyelmen kívül');

worker = (await import('../netlify/functions/ai-worker-background.mjs')).default;
const ai = (await import('../netlify/functions/api-ai.mjs')).default;
const login = (await import('../netlify/functions/api-login.mjs')).default;
const lr = await login(new Request('https://x.test/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: 'teszt-jelszo' }) }));
const H = { cookie: lr.headers.get('set-cookie').split(';')[0], 'content-type': 'application/json' };
const chk = await (await ai(new Request('https://x.test/api/gemini-check', { method: 'POST', headers: H, body: '{}' }))).json();
assert.equal(chk.state, 'érvényes'); assert.equal(chk.order.find(o => o.model === 'gemini-4-neon').available, false);
console.log('✓ kulcsellenőrzés: sorrend és elérhetőség');
const st = await ai(new Request('https://x.test/api/ai-evaluate', { method: 'POST', headers: H, body: JSON.stringify({ prompt: 'p', input: {} }) }));
assert.equal(st.status, 202); const { jobId } = await st.json();
const job = await (await ai(new Request('https://x.test/api/ai-job?id=' + jobId, { headers: H }))).json();
assert.equal(job.status, 'kész'); assert.equal(job.model, 'gemini-4-hydrogen'); assert.equal(job.result.osszegzes, 'ok'); assert.equal(job.input, undefined);
console.log('✓ háttérfeladat: indítás, lekérdezés, eredmény');
