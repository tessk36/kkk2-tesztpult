// AI-segéd: Gemini függvényhívásos ciklus (tesztpult-eszköz, openinfnav-eszköz SSE-vel, XML-javaslat XSD-vel), háttérfeladat.
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
Object.assign(process.env, { BLOBS_LOCAL_DIR: mkdtempSync(join(tmpdir(), 'as-')), APP_PASSWORD: 'teszt-jelszo', SESSION_SECRET: 'x'.repeat(40), GEMINI_API_KEY: 'k-teszt', KKK2_PASS_106064: 'pw' });
const good = readFileSync('test/fixtures/CC415_TW.xml', 'utf8');
const seen = { gemini: [], oi: [] }; let worker;
globalThis.fetch = async (url, opt = {}) => {
  url = String(url);
  if (url.includes('ai-worker-background')) { await worker(new Request('https://x.test/w', opt)); return new Response(null, { status: 202 }); }
  if (url === 'https://openinfnav.netlify.app/mcp') {
    const m = JSON.parse(opt.body); seen.oi.push(m.method);
    if (!m.id) return new Response(null, { status: 202 });
    const result = m.method === 'initialize' ? { protocolVersion: '2025-06-18', capabilities: {} } : { content: [{ type: 'text', text: JSON.stringify({ talalatok: [{ cim: 'R0995', url: 'https://info.nav.gov.hu/r0995' }] }) }] };
    return new Response(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: m.id, result })}\n\n`, { headers: { 'content-type': 'text/event-stream', 'mcp-session-id': 's1' } });
  }
  assert.ok(url.startsWith('https://generativelanguage.googleapis.com/v1beta/'), url);
  if (url.includes('/models?')) return Response.json({ models: [{ name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] }] });
  const b = JSON.parse(opt.body); seen.gemini.push(b);
  assert.ok(b.tools[0].functionDeclarations.some(d => d.name === 'oi_kb_kereses'));
  assert.ok(!b.tools[0].functionDeclarations.some(d => ['xml_bekuldes', 'futas_inditasa', 'teendo_valasz'].includes(d.name)), 'beküldő eszköz nem lehet az AI-nál');
  assert.ok(!JSON.stringify(b.tools).includes('additionalProperties'));
  const n = seen.gemini.length;
  const fc = (name, args) => Response.json({ candidates: [{ content: { role: 'model', parts: [{ functionCall: { name, args }, thoughtSignature: 'sig' + n }] } }] });
  if (n === 1) { assert.match(b.contents.at(-1).parts[0].text, /Egyedi teszt[\s\S]*VPEnvelope/); return fc('oi_kb_kereses', { kerdes: 'R0995' }); }
  if (n === 2) { assert.equal(b.contents.at(-1).parts[0].functionResponse.name, 'oi_kb_kereses'); assert.equal(b.contents.at(-2).parts[0].thoughtSignature, 'sig1'); return fc('xml_ellenorzes', { xml: good }); }
  if (n === 3) { assert.equal(b.contents.at(-1).parts[0].functionResponse.response.result.valid, true); return fc('javaslat_xml', { xml: good, leiras: '- Declarant EORI csere HU0001092419-re' }); }
  return Response.json({ candidates: [{ content: { role: 'model', parts: [{ text: 'A R0995 szerint a nyilatkozattevő EORI nem érvényes; kicseréltem. Forrás: https://info.nav.gov.hu/r0995' }] } }] });
};
worker = (await import('../netlify/functions/ai-worker-background.mjs')).default;
const ai = (await import('../netlify/functions/api-ai.mjs')).default;
const login = (await import('../netlify/functions/api-login.mjs')).default;
const lr = await login(new Request('https://x.test/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: 'teszt-jelszo' }) }));
const H = { cookie: lr.headers.get('set-cookie').split(';')[0], 'content-type': 'application/json' };
assert.equal((await ai(new Request('https://x.test/api/ai-assist', { method: 'POST', headers: H, body: '{"message":""}' }))).status, 400);
const st = await ai(new Request('https://x.test/api/ai-assist', { method: 'POST', headers: H, body: JSON.stringify({ message: 'javítsd ki a hibás XML-t', context: { oldal: 'Egyedi teszt', xml: good } }) }));
assert.equal(st.status, 202); const { jobId } = await st.json();
const j = await (await ai(new Request('https://x.test/api/ai-job?id=' + jobId, { headers: H }))).json();
assert.equal(j.status, 'kész', j.error); assert.deepEqual(j.steps, ['oi_kb_kereses', 'xml_ellenorzes', 'javaslat_xml']);
assert.match(j.result.text, /R0995/); assert.equal(j.result.proposals.length, 1); assert.equal(j.result.proposals[0].xsd.valid, true);
assert.deepEqual(j.result.tools.map(t => t.ok), [true, true, true]); assert.deepEqual(seen.oi.slice(0, 3), ['initialize', 'notifications/initialized', 'tools/call']);
console.log('✓ AI-segéd: openinfnav (SSE), XSD-ellenőrzés, XML-javaslat; beküldő eszköz nincs az AI-nál; háttérfeladat lépésekkel');
