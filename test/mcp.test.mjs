// MCP-szerver: hitelesítés, protokoll (initialize, tools/list, tools/call), minták, XSD, beküldés (NAV utánozva), napló.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const TOKEN = 't'.repeat(40);
Object.assign(process.env, { BLOBS_LOCAL_DIR: mkdtempSync(join(tmpdir(), 'mcp-')), APP_PASSWORD: 'teszt-jelszo', SESSION_SECRET: 'x'.repeat(40), KKK2_PASS_106064: 'pw', MCP_TOKEN: TOKEN, SEND_GAP_MS: '0' });
const TEST = 'https://kkk.nav.gov.hu/teszt/2/ws/users/messagehandler.asmx';
const NS = 'http://soap.vam.gov.hu/KKK/messagehandler/1.0';
const soap = i => `<?xml version="1.0"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>${i}</soap:Body></soap:Envelope>`;
let uploads = 0;
globalThis.fetch = async (url, opt = {}) => {
  url = String(url); if (url !== TEST) throw new Error('nem várt cím ' + url);
  const op = opt.headers.SOAPAction.split('/').pop().replace('"', '');
  if (op === 'ConnectionTest') return new Response(soap(`<ConnectionTestResponse xmlns="${NS}"><status><ID>0</ID><Message>OK</Message></status></ConnectionTestResponse>`));
  if (op === 'Upload') { uploads++; return new Response(soap(`<UploadResponse xmlns="${NS}"><status><ID>0</ID><Message>OK</Message></status></UploadResponse>`)); }
  throw new Error(op);
};
const mcp = (await import('../netlify/functions/mcp.mjs')).default;
const rpc = async (body, { token = TOKEN, path = '/mcp' } = {}) => mcp(new Request('https://tp.test' + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) }));
const tool = async (name, args = {}) => { const r = await (await rpc({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name, arguments: args } })).json(); assert.ok(r.result, JSON.stringify(r)); return { ...r.result, data: JSON.parse(r.result.content[0].text) }; };

assert.equal((await rpc({ jsonrpc: '2.0', id: 1, method: 'ping' }, { token: null })).status, 401);
assert.equal((await rpc({ jsonrpc: '2.0', id: 1, method: 'ping' }, { token: 'rossz'.repeat(8) })).status, 401);
assert.equal((await rpc({ jsonrpc: '2.0', id: 1, method: 'ping' }, { token: null, path: '/mcp/' + TOKEN })).status, 200);
console.log('✓ MCP: token nélkül 401, Bearer és /mcp/<token> elfogadva');

const init = await (await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } })).json();
assert.equal(init.result.protocolVersion, '2025-06-18'); assert.ok(init.result.capabilities.tools);
assert.equal((await rpc({ jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
const list = await (await rpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' })).json();
assert.equal(list.result.tools.length, 15);
console.log('✓ MCP: initialize, értesítés 202, tools/list (15 eszköz)');

for (const t of ['AES-CC515C', 'AIS-CC415', 'EVAM-IM415']) {
  const m = await tool('xml_minta', { tipus: t }); assert.match(m.data.xml, new RegExp(m.data.guid));
  const v = await tool('xml_ellenorzes', { xml: m.data.xml }); assert.equal(v.data.valid, true, t + ' ' + JSON.stringify(v.data.errors?.slice(0, 2)));
}
console.log('✓ MCP: mintaüzenetek friss azonosítókkal, mindhárom XSD-érvényes');

const st = await tool('statusz'); assert.equal(st.data.testLock, true);
const ct = await tool('kapcsolatteszt'); assert.equal(ct.data.results[0].id, 0);
const m = await tool('xml_minta', { tipus: 'AIS-CC415' });
const s = await tool('xml_bekuldes', { xml: m.data.xml, eset: 'AIS-P01' }); assert.equal(s.data.ok, true); assert.equal(uploads, 1);
const bad = await tool('xml_bekuldes', { xml: m.data.xml.replace(/<LRN>[^<]+/, '<LRN>X-#1') }); assert.equal(bad.data.ok, false); assert.equal(bad.data.stage, 'xsd'); assert.equal(uploads, 1);
const runs = await tool('futasok'); assert.ok(runs.data.runs.length >= 1);
const lg = await tool('naplo'); assert.ok(lg.data.sorok.some(l => l.includes('[MCP]')) || lg.data.sorok.some(l => l.includes('Upload')));
const u = await tool('uzenet', { guid: m.data.guid }); assert.equal(u.data.talalat, 0);
const e = await (await rpc({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'nincs_ilyen' } })).json(); assert.equal(e.error.code, -32602);
console.log('✓ MCP: státusz, kapcsolatteszt, beküldés, XSD-kapu, futások, napló, GUID-keresés');
process.exit(0);
