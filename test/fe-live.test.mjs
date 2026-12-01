// Felületi teszt (jsdom):  a NAV KKK2 teszt-végpontot ebben a folyamatban utánozzuk (fetch elfogása),
// a tesztzár címe nem változik. Futtatás: npm test
import { readFileSync, rmSync, mkdtempSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const dir = mkdtempSync(join(tmpdir(), 'tp-'));
Object.assign(process.env, { BLOBS_LOCAL_DIR: dir, APP_PASSWORD: 'teszt-jelszo', SESSION_SECRET: 'x'.repeat(40), KKK2_PASS_106064: 'pw', SEND_GAP_MS: '0' });
const TEST = 'https://kkk.nav.gov.hu/teszt/2/ws/users/messagehandler.asmx';
const sent = []; const outbox = { 'http://vam.gov.hu/AIS': [], 'http://vam.gov.hu/AES': [], 'http://vam.gov.hu/EVAM': [] };
const soap = inner => `<?xml version="1.0"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>${inner}</soap:Body></soap:Envelope>`;
const NS = 'http://soap.vam.gov.hu/KKK/messagehandler/1.0';
const realFetch = globalThis.fetch;
const handlers = {};
globalThis.fetch = async (url, opt = {}) => {
  url = String(url);
  if (url.includes('/.netlify/functions/load-step-background')) { await (await import('../netlify/functions/load-step-background.mjs')).default(new Request('https://x.test/l', opt)); return new Response(null, { status: 202 }); }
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
      const to = (xml.match(/<vp:To>([^<]+)/)||[])[1]; const q = (outbox[to] = outbox[to] || []);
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
const H = { login: await F('api-login'), status: await F('api-status'), runs: await F('api-runs'), send: await F('api-send'), conn: await F('api-connection'), misc: await F('api-misc'), sched: await F('api-schedules'), ai: await F('api-ai'), msgs: await F('api-messages'), val: await F('api-validate') };
const poll = await F('poll');
const route = p => p.startsWith('/api/login') || p.startsWith('/api/logout') ? H.login : p.startsWith('/api/status') ? H.status : p.startsWith('/api/runs') ? H.runs : p.startsWith('/api/send') ? H.send : p.startsWith('/api/connection') ? H.conn : /^\/api\/messages/.test(p) ? H.msgs : p.startsWith('/api/validate') ? H.val : /^\/api\/(log|inbox|reviews|unmatched)/.test(p) ? H.misc : /^\/api\/(schedule|load)/.test(p) ? H.sched : H.ai;
let jar = '';
const html = readFileSync('public/index.html', 'utf8').replace("if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();", 'window.__boot=boot;');
const errs = [];
const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://tp.test/#futas', beforeParse(w) { w.scrollTo = () => {}; w.addEventListener('error', e => errs.push(e.message));
  w.fetch = async (path, opt = {}) => { const req = new Request('https://tp.test' + path, { method: opt.method || 'GET', headers: { ...(opt.headers || {}), cookie: jar }, body: opt.body }); const res = await route(path)(req); const sc = res.headers.get('set-cookie'); if (sc) jar = sc.split(';')[0]; return res; }; } });
const w = dom.window, d = w.document, q = s => d.querySelector(s);
const sleep = ms => new Promise(r => setTimeout(r, ms));
await sleep(200); await w.__boot(); await sleep(50);
assert.ok(q('#lv-login'), 'belépő ablak'); q('#lv-pw').value = 'teszt-jelszo';
q('#lv-login form').dispatchEvent(new w.Event('submit', { cancelable: true })); await sleep(300);
assert.ok(jar.startsWith('tp_session='));
q('#lv-login').remove(); await w.__boot(); await sleep(400);
console.log('mód:', q('#lv-mode').textContent);
assert.match(q('#lv-mode').textContent, /Élő mód/);
assert.match(q('.foot').textContent, /tesztzár/, 'a prototípus-felirat élő módban cserélődik');
{ const before = sent.length; const good = readFileSync(new URL('./fixtures/CC415_TW.xml', import.meta.url), 'utf8');
  w.__tpQueue.push({ g: 'G', l: 'L1', msg: 'CC415', xml: good }); q('#ov-now').click(); await sleep(800);
  assert.equal(sent.length, before + 1, 'Küldés most élesben beküld'); assert.match(q('#ov-msg').textContent, /Elküldve: 1 db/); console.log('✓ Áttekintés: Küldés most élesben'); }
{ const { validate } = await import('../netlify/functions/lib/xsd.mjs');
  const cases = { ex: { 'KN-kiegészítés (2 jegy)': '00', 'Csomagok száma': '2' }, im: { 'TARIC-kód (10 jegy)': '8708401000' }, h7: { 'Termékazonosító (C129)': 'ABC123' } };
  for (const [id, set] of Object.entries(cases)) { const x = w.__invXmlFor(id, set); assert.ok(!x.includes('…'), id + ': nincs kihagyás'); const v = await validate(x); assert.equal(v.valid, true, id + ': ' + JSON.stringify(v.errors?.slice(0, 3))); }
  const ex = w.__invXmlFor('ex'); assert.match(ex, /<numberOfPackages>2</); assert.match(ex, /<grossMass>300</);
  w.__invXmlFor('im', { 'TARIC-kód (10 jegy)': '8708401000' }); w.__invRedraw(); await sleep(400);
  assert.ok(!q('#inv-xml').textContent.includes('…'), 'a képernyőn a teljes XML'); assert.match(q('#inv-checks li').textContent, /XSD \(szerver.*Érvényes/);
  console.log('✓ Számlából XML: teljes, sémának megfelelő XML (AES, AIS, H7), a képernyőn is a beküldendő XML, szerveres XSD'); }
{ q('#lg-nodl').checked = false; q('#lg-sort').value = 'desc'; q('#lg-sort').dispatchEvent(new w.Event('change'));
  const L = q('#lg').textContent.split('\n'); assert.ok(L.length > 2 && L[0].slice(0, 21) >= L[L.length - 1].slice(0, 21), 'legújabb elöl');
  q('#lg-sort').value = 'asc'; q('#lg-sort').dispatchEvent(new w.Event('change'));
  const A = q('#lg').textContent.split('\n'); assert.ok(A[0].slice(0, 21) <= A[A.length - 1].slice(0, 21), 'legrégebbi elöl');
  q('#lg-cat').value = 't1'; q('#lg-cat').dispatchEvent(new w.Event('change')); assert.ok(q('#lg').textContent.split('\n').every(l => /\[T1\]|Upload/.test(l)));
  console.log('✓ Napló: sorrend és eseményszűrés'); }

q('#st-conn').click(); await sleep(300); console.log('kapcsolatteszt:', q('#st-conn-r').textContent);
q('#run-n').value = '10'; q('#run-go').click(); await sleep(4000);
console.log('futás:', q('#run-state').textContent);
await poll(); await poll(); await sleep(100);

await w.__pollNow(); await sleep(500);
console.log('cím:', q('#run-title').textContent);
console.log('sorok:', [...d.querySelectorAll('#run-body tr')].slice(0,12).map(t => t.textContent.replace(/\s+/g,' ').slice(0,110)).join('\n'));
assert.deepEqual(errs, []); assert.match(q('#run-title').textContent, /egyezett/);
console.log('✓ felület élő módban: belépés, kapcsolatteszt, regressziós futás, kiértékelés');
{ w.location.hash = '#bejovo'; w.dispatchEvent(new w.HashChangeEvent('hashchange')); await sleep(600);
  const rows = d.querySelectorAll('#bj-body tr[data-i]'); assert.ok(rows.length > 0, 'bejövő üzenetek listája');
  assert.match(q('#bj-sum').textContent, /üzenet érkezett/); console.log('összesítés:', q('#bj-sum').textContent.replace(/\s+/g, ' ').slice(0, 160));
  rows[0].click(); await sleep(100); assert.match(q('#bj-det').textContent, /RelatesTo/);
  q('#bj-raw').click(); await sleep(300); assert.match(q('#bj-xml').textContent, /VPEnvelope|Envelope/);
  q('#bj-filter').click(); await sleep(400); const n2 = d.querySelectorAll('#bj-body tr[data-i]').length; assert.ok(n2 >= 1 && n2 <= rows.length);
  q('#bj-own').value = '0'; q('#bj-own').dispatchEvent(new w.Event('change')); await sleep(300);
  console.log('✓ Bejövő üzenetek: napi lista, összesítés, részletek, nyers XML, GUID-szűrés'); }

{ q('#bj-own').value = ''; q('#bj-q').value = ''; q('#bj-own').dispatchEvent(new w.Event('change')); await sleep(400);
  const g = [...d.querySelectorAll('#bj-body tr[data-i] .g')].map(x => x.textContent.trim()).find(x => x !== '—'); w.location.hash = '#egyedi'; w.dispatchEvent(new w.HashChangeEvent('hashchange')); await sleep(100);
  w.location.hash = '#bejovo?guid=' + g.toLowerCase(); w.dispatchEvent(new w.HashChangeEvent('hashchange')); await sleep(700);
  assert.equal(q('#bj-q').value, g); assert.equal(q('#bj-day').value, 'all'); assert.equal(w.location.hash, '#bejovo');
  const rs = [...d.querySelectorAll('#bj-body tr[data-i]')]; assert.ok(rs.length >= 1 && rs.every(r => r.querySelector('.g').textContent.trim() === g), 'csak a GUID üzenetei');
  assert.match(q('#bj-det').textContent, new RegExp(g), 'részletek megnyitva');
  w.location.hash = '#bejovo?guid=00000000-0000-0000-0000-000000000000'; w.dispatchEvent(new w.HashChangeEvent('hashchange')); await sleep(600);
  assert.match(q('#bj-det').textContent, /még nem jött válasz/);
  console.log('✓ Bejövő: GUID-os mélylink (minden nap, szűrt lista, részletek; még nincs válasz → jelzés)'); }{ w.location.hash = '#futas'; w.dispatchEvent(new w.HashChangeEvent('hashchange')); await sleep(50);
  assert.equal(q('#rtabs').hidden, false); assert.equal(q('.nav a[data-grp="reg"]').getAttribute('aria-current'), 'page');
  w.location.hash = '#egyedi'; w.dispatchEvent(new w.HashChangeEvent('hashchange')); await sleep(50); assert.equal(q('#rtabs').hidden, true);
  const before = sent.length; const good = readFileSync(new URL('./fixtures/CC415_TW.xml', import.meta.url), 'utf8');
  q('#eg-xml').value = good; q('#eg-new').click(); const g2 = (q('#eg-xml').value.match(/uuid:([^<]+)/) || [])[1]; assert.ok(g2 && !good.includes(g2));
  q('#eg-send').click(); await sleep(1500);
  assert.equal(sent.length, before + 1, 'Egyedi teszt beküld'); assert.match(q('#eg-msg').textContent, /Elküldve/); assert.match(q('#eg-chain').textContent, /Upload/);
  q('#eg-xml').value = good.replace(/<LRN>[^<]+/, '<LRN>X-#1'); q('#eg-send').click(); await sleep(800); assert.equal(sent.length, before + 1, 'hibás XML nem megy ki'); assert.match(q('#eg-msg').textContent, /hibát talált/);
  console.log('✓ Menü és regressziós fülek; Egyedi teszt: új GUID/LRN, ellenőrzés, beküldés, válaszlánc, hibás XML megállítva'); }
{ w.location.hash = '#terheles'; w.dispatchEvent(new w.HashChangeEvent('hashchange')); await sleep(300);
  const cb = q('#ld-clist input[data-c="AIS-P01"]'); cb.checked = true; cb.dispatchEvent(new w.Event('change', { bubbles: true }));
  assert.equal(d.querySelectorAll('#ld-sel tbody tr').length, 2, 'két kijelölt teszteset');
  const wi = d.querySelectorAll('#ld-sel [data-w]')[1]; wi.value = '3'; wi.dispatchEvent(new w.Event('input', { bubbles: true }));
  assert.equal(d.querySelectorAll('#ld-sel [data-cnt]')[1].value, '75', '100 db 1:3 arányban');
  q('#ld-n').value = '8'; q('#ld-n').dispatchEvent(new w.Event('input', { bubbles: true })); assert.equal(d.querySelectorAll('#ld-sel [data-cnt]')[1].value, '6', 'darabszám módosítása átszámol');
  assert.match(q('#ld-kpis').textContent, /^1Kötegek/, 'KPI frissül');
  const c0 = d.querySelectorAll('#ld-sel [data-cnt]')[0]; c0.value = '3'; c0.dispatchEvent(new w.Event('input', { bubbles: true }));
  assert.equal(q('#ld-n').value, '9'); assert.equal(q('#ld-n').readOnly, true); assert.match(q('#ld-sum').textContent, /kézi darabszám, összesen 9/);
  q('.hlp[data-h="int"]').click(); assert.match(q('#ld-h-int').textContent, /5 percenként fut/);
  const good = readFileSync(new URL('./fixtures/CC415_TW.xml', import.meta.url), 'utf8');
  const f = new w.File([good], 'sajat.xml', { type: 'text/xml' }); Object.defineProperty(q('#ld-file'), 'files', { value: [f], configurable: true }); q('#ld-file').dispatchEvent(new w.Event('change')); await sleep(1500);
  assert.match(q('#ld-sel').textContent, /sajat\.xml[\s\S]*rendben/, 'feltöltött XML, XSD rendben');
  q('#ld-form').dispatchEvent(new w.Event('submit', { cancelable: true })); await sleep(2500);
  assert.match(q('#ld-state').textContent, /Elindítva.*3 sablon \(darab 3 \+ 6 \+ 0\).*első köteg most indul/, q('#ld-state').textContent); assert.match(q('#ld-jobs').textContent, /AIS-P01/);
  console.log('✓ Terheléses teszt: több teszteset kijelölése, arány, XML feltöltés XSD-vel, indítás, feladatlista'); }
{ w.location.hash = '#egyedi'; w.dispatchEvent(new w.HashChangeEvent('hashchange')); await sleep(50);
  q('#eg-xml').value = readFileSync(new URL('./fixtures/CC415_TW.xml', import.meta.url), 'utf8');
  q('#ai-fab').click(); await sleep(50); assert.equal(q('#ai-panel').hidden, false); assert.match(q('#ai-page').textContent, /Egyedi teszt/);
  assert.equal(q('#ai-attach').disabled, false); assert.match(q('#ai-quick').textContent, /Javítsd ki a hibás XML-t/);
  q('#ai-close').click(); assert.equal(q('#ai-panel').hidden, true);
  console.log('✓ AI-segéd: jobb felső gomb, oldalkontextus, XML-csatolás, gyorsgombok'); }
globalThis.fetch = realFetch; rmSync(dir, { recursive: true, force: true });
process.exit(0);

