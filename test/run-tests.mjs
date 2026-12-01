// Helyi teszt: a NAV KKK2 teszt-végpontot ebben a folyamatban utánozzuk (fetch elfogása),
// a tesztzár címe nem változik. Futtatás: npm test
import { readFileSync, rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const dir = mkdtempSync(join(tmpdir(), 'tp-'));
Object.assign(process.env, { BLOBS_LOCAL_DIR: dir, APP_PASSWORD: 'teszt-jelszo', SESSION_SECRET: 'x'.repeat(40), KKK2_PASS_106064: 'pw', SEND_GAP_MS: '0' });
const TEST = 'https://kkk.nav.gov.hu/teszt/2/ws/users/messagehandler.asmx';
const sent = []; const outbox = { 'http://vam.gov.hu/AIS': [] };
const soap = inner => `<?xml version="1.0"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>${inner}</soap:Body></soap:Envelope>`;
const NS = 'http://soap.vam.gov.hu/KKK/messagehandler/1.0';
const realFetch = globalThis.fetch;
const handlers = {};
globalThis.fetch = async (url, opt = {}) => {
  url = String(url);
  if (url.includes('/.netlify/functions/run-worker-background')) { await handlers.worker(new Request('https://x.test/.netlify/functions/run-worker-background', opt)); return new Response(null, { status: 202 }); }
  if (url !== TEST) throw new Error('Tesztben nem várt cím: ' + url);
  const body = opt.body; const op = opt.headers.SOAPAction.split('/').pop().replace('"', '');
  assert.match(opt.headers.authorization, /^Basic /);
  if (op === 'ConnectionTest') return new Response(soap(`<ConnectionTestResponse xmlns="${NS}"><status><ID>0</ID><Message>OK</Message></status></ConnectionTestResponse>`));
  if (op === 'Upload') {
    const id = body.match(/<ID>([^<]+)/)[1]; const xml = Buffer.from(body.match(/<Content>([^<]+)/)[1], 'base64').toString();
    const dup = sent.includes(id); sent.push(id);
    const lrn = (xml.match(/<LRN>([^<]+)/) || [])[1];
    if (!dup) {
      const rel = `<vp:RelatesTo>uuid:${id}</vp:RelatesTo>`;
      const env = (t, b) => Buffer.from(`<vp:VPEnvelope xmlns:vp="http://schemas.vam.gov.hu/VPEnvelope/1.0"><vp:Header><vp:MessageID>uuid:${crypto.randomUUID()}</vp:MessageID>${rel}<vp:MessageType>${t}</vp:MessageType></vp:Header><vp:Body>${b}</vp:Body></vp:VPEnvelope>`).toString('base64');
      const q = outbox['http://vam.gov.hu/AIS'];
      q.push(env('R', '<vpr:Receipt xmlns:vpr="http://schemas.vam.gov.hu/VPReceipt/1.0"><vpr:Event>Receive</vpr:Event></vpr:Receipt>'));
      q.push(env('R', '<vpr:Receipt xmlns:vpr="http://schemas.vam.gov.hu/VPReceipt/1.0"><vpr:Event>Delivery</vpr:Event></vpr:Receipt>'));
      q.push(env('CC428', `<n0:CC428 xmlns:n0="http://schemas.nav.gov.hu/AIS/CC428/1.0"><n0:ImportOperation><LRN>${lrn}</LRN><MRN>26HU121000A0AB12R3</MRN></n0:ImportOperation></n0:CC428>`));
      q.push(env('CC429', `<n0:CC429 xmlns:n0="x"><n0:MRN>26HU121000A0AB12R3</n0:MRN></n0:CC429>`));
      q.push(env('CCH10', `<n0:CCH10 xmlns:n0="x"><n0:MRN>26HU121000A0AB12R3</n0:MRN><n0:dutyAmount>51100</n0:dutyAmount><n0:taxAmount>112433</n0:taxAmount></n0:CCH10>`));
    }
    return new Response(soap(`<UploadResponse xmlns="${NS}"><status><ID>${dup ? 10507 : 0}</ID><Message>${dup ? 'Dup' : 'OK'}</Message></status></UploadResponse>`));
  }
  if (op === 'Download') {
    const ch = body.match(/<channelName>([^<]+)/)[1]; const q = outbox[ch] || []; const take = q.splice(0, 50);
    return new Response(soap(`<DownloadResponse xmlns="${NS}"><messages>${take.map((c, i) => `<Message><ID>m${Date.now()}${i}</ID><CreatedAt>2026-11-29T10:00:00</CreatedAt><Content>${c}</Content></Message>`).join('')}</messages><status><ID>0</ID><Message>OK</Message></status></DownloadResponse>`));
  }
  if (op === 'Delete') return new Response(soap(`<DeleteResponse xmlns="${NS}"><statuses><Status><ID>0</ID></Status></statuses></DeleteResponse>`));
  throw new Error('ismeretlen művelet ' + op);
};

const F = n => import(`../netlify/functions/${n}.mjs`).then(m => m.default);
handlers.worker = await F('run-worker-background');
const login = await F('api-login'), status = await F('api-status'), runs = await F('api-runs'), poll = await F('poll'), send = await F('api-send'), conn = await F('api-connection'), misc = await F('api-misc'), val = await F('api-validate');

// 1. Belépés
let r = await login(new Request('https://x.test/api/login', { method: 'POST', body: JSON.stringify({ password: 'rossz' }) }));
assert.equal(r.status, 401);
r = await login(new Request('https://x.test/api/login', { method: 'POST', body: JSON.stringify({ password: 'teszt-jelszo' }) }));
assert.equal(r.status, 200); const cookie = r.headers.get('set-cookie').split(';')[0];
const H = { cookie };
assert.equal((await status(new Request('https://x.test/api/status'))).status, 401, 'süti nélkül tilos');
const st = await (await status(new Request('https://x.test/api/status', { headers: H }))).json();
assert.equal(st.testLock, true); assert.ok(!JSON.stringify(st).includes('"pw"') || st.profiles.every(p => typeof p.pw === 'boolean'));
assert.ok(!JSON.stringify(st).includes('teszt-jelszo'), 'jelszó nem kerülhet ki');
console.log('✓ belépés, tesztzár, titok nem szivárog');

// 2. Kapcsolatteszt
const ct = await (await conn(new Request('https://x.test/api/connection-test', { method: 'POST', headers: H }))).json();
assert.ok(ct.results.some(x => x.user === '106064' && x.id === 0)); console.log('✓ ConnectionTest');

// 3. XSD-kapu: hibás XML nem megy ki
const good = readFileSync(new URL('./fixtures/CC415_TW.xml', import.meta.url), 'utf8');
const bad = good.replace('<LRN>IM261128TW000001</LRN>', '<LRN>IM-26#1</LRN>');
r = await send(new Request('https://x.test/api/send', { method: 'POST', headers: H, body: JSON.stringify({ xml: bad }) }));
assert.equal(r.status, 422); assert.equal(sent.length, 0); console.log('✓ XSD-hibás XML nem ment ki');
const v = await (await val(new Request('https://x.test/api/validate', { method: 'POST', headers: H, body: JSON.stringify({ xml: good }) }))).json();
assert.equal(v.valid, true, JSON.stringify(v.errors)); console.log('✓ XSD-ellenőrzés: CC415 érvényes');

// 4. Rossz csatorna/felhasználó
r = await send(new Request('https://x.test/api/send', { method: 'POST', headers: H, body: JSON.stringify({ xml: good.replace('user:106064', 'user:55555') }) }));
assert.equal(r.status, 422); console.log('✓ ismeretlen profil elutasítva');

// 5. Futás: 2 tétel, a második ugyanazzal a GUID-dal (10507 = sikeres újraküldés)
const g = good.match(/uuid:([0-9A-F-]{36})/i)[1];
r = await runs(new Request('https://x.test/api/runs', { method: 'POST', headers: H, body: JSON.stringify({ label: 'teszt', items: [{ caseId: 'AIS-P03', xml: good, lrn: 'IM261128TW000001' }, { caseId: 'NEG-01', xml: good }] }) }));
assert.equal(r.status, 201); const { runId } = await r.json();
assert.equal(sent.length, 2);
await poll();
const view = await (await runs(new Request(`https://x.test/api/runs/${runId}`, { headers: H }))).json();
const it = view.items[0];
assert.equal(it.upload.upload.statusId, 0); assert.equal(view.items[1].upload.upload.statusId, 10507);
const types = it.responses.map(x => x.type);
assert.deepEqual(types, ['Receive', 'Delivery', 'CC428', 'CC429', 'CCH10']);
assert.equal(it.responses.find(x => x.type === 'CCH10').amounts.dutyAmount, 51100);
console.log('✓ futás: beküldés, 10507 újraküldés, letöltés, válaszlánc hozzárendelése (RelatesTo), CCH10 összegek');

// 6. Napló: időbélyeg-formátum, nincs titok
const lg = await (await misc(new Request('https://x.test/api/log', { headers: H }))).json();
assert.ok(lg.lines.length > 5); assert.match(lg.lines[0], /^\d{4}\.\d{2}\.\d{2}\. \d{2}:\d{2}:\d{2}  /);
assert.ok(!lg.lines.join('\n').match(/teszt-jelszo|Basic [A-Za-z0-9+/=]{6,}/)); console.log('✓ napló: KKK2-formátum, titok nélkül');

// 7. Tesztzár: más végpont tilos
process.env.KKK2_ENDPOINT = 'https://kkk.nav.gov.hu/eles/2/ws/users/messagehandler.asmx';
r = await send(new Request('https://x.test/api/send', { method: 'POST', headers: H, body: JSON.stringify({ xml: good.replace(g, crypto.randomUUID().toUpperCase()) }) }));
const j = await r.json(); assert.equal(r.status, 422); assert.match(j.error, /Tesztzár/); delete process.env.KKK2_ENDPOINT;
console.log('✓ tesztzár: éles végpont tiltva');

// Közös postafiók védelme: friss saját beküldés nélkül a letöltő nem nyúl a NAV-postafiókhoz
{ const { setJSON } = await import('../netlify/functions/lib/store.mjs');
  await setJSON('poll/active', { until: Date.now() - 1000 });
  const f0 = globalThis.fetch; let n = 0; globalThis.fetch = async (u, o) => { n++; return f0(u, o); };
  await poll(); assert.equal(n, 0, 'szünetelő letöltés nem hívhatja a NAV-ot');
  process.env.POLL_MODE = 'always'; await poll(); assert.ok(n > 0); delete process.env.POLL_MODE; globalThis.fetch = f0;
  const um = await (await misc(new Request('https://x.test/api/unmatched?limit=5', { headers: H }))).json();
  assert.equal(typeof um.total, 'number'); assert.equal(um.poll.mode, 'csak saját beküldés után'); }
console.log('✓ letöltés csak saját beküldés után; nem saját üzenetek exportja');
{ const { setJSON, store } = await import('../netlify/functions/lib/store.mjs');
  for (let i = 0; i < 3; i++) { await setJSON(`unmatched/old${i}`, { type: 'CC528C', channel: 'http://vam.gov.hu/AES', relatesTo: 'abc', downloadedAt: Date.parse('2026-11-30T23:05:00Z') }); await store().set(`raw/_unmatched/old${i}`, '<x/>'); }
  const msgs = (await import('../netlify/functions/api-messages.mjs')).default;
  let m0 = await (await msgs(new Request('https://x.test/api/messages', { headers: H }))).json(); assert.ok(m0.unindexed >= 3);
  const bf = await (await msgs(new Request('https://x.test/api/messages/backfill', { method: 'POST', headers: H, body: '{}' }))).json(); assert.equal(bf.left, 0);
  const m1 = await (await msgs(new Request('https://x.test/api/messages?day=20261201&channel=http://vam.gov.hu/AES&matched=0', { headers: H }))).json();
  assert.equal(m1.count, 3); assert.equal(m1.summary[0].type, 'CC528C');
  const raw = await msgs(new Request('https://x.test/api/messages/raw?key=raw/_unmatched/old0', { headers: H })); assert.equal(await raw.text(), '<x/>'); }
console.log('✓ bejövő üzenetek: utólagos felvétel, napi szűrés csatornára és saját/nem saját, nyers XML');

globalThis.fetch = realFetch; rmSync(dir, { recursive: true, force: true });
console.log('Minden teszt rendben.');
