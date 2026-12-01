// MCP-szerver (Model Context Protocol, Streamable HTTP, állapotmentes JSON-válaszokkal).
// Egy AI-kliens (pl. Claude) ezen keresztül olvashatja a tesztpult adatait, küldhet be XML-t a NAV UAT-ba,
// indíthat futást, válaszolhat a Teendőkre és rögzíthet ellenőri döntést.
// Hozzáférés: MCP_TOKEN környezeti változó (legalább 32 karakter); a kliens „Authorization: Bearer <token>”
// fejlécben vagy a /mcp/<token> címben adja meg. A tesztzár itt is érvényes: minden beküldés a meglévő
// végpontokon megy át (XSD-kapu, profil, csak a NAV ügyfél-tesztkörnyezete).
import { timingSafeEqual, randomUUID } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { issue } from './lib/auth.mjs';
import { env } from './lib/config.mjs';
import { log } from './lib/log.mjs';
import apiStatus from './api-status.mjs';
import apiConn from './api-connection.mjs';
import apiSend from './api-send.mjs';
import apiRuns from './api-runs.mjs';
import apiMisc from './api-misc.mjs';
import apiMsgs from './api-messages.mjs';
import apiValidate from './api-validate.mjs';

const VERSION = '1.0.0';
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

function authorized(req) {
  const want = env('MCP_TOKEN'); if (!want || want.length < 32) return null;            // nincs bekapcsolva
  const url = new URL(req.url);
  const fromPath = url.pathname.split('/')[2] || '';
  const fromHeader = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const got = fromHeader || fromPath;
  try { return got.length === want.length && timingSafeEqual(Buffer.from(got), Buffer.from(want)); } catch { return false; }
}

// Belső hívás a meglévő végpontokra, érvényes munkamenettel (így ugyanaz a logika és ugyanazok a korlátok érvényesek).
async function call(handler, origin, path, { method = 'GET', body } = {}) {
  const cookie = issue(1).split(';')[0];
  const res = await handler(new Request(origin + path, { method, headers: { cookie, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }));
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('json') ? await res.json().catch(() => ({})) : await res.text();
  return { ok: res.ok, status: res.status, data };
}

// Mintaüzenetek friss azonosítókkal (a robot és a tesztek sémán ellenőrzött mintáiból).
const pad = n => String(n).padStart(2, '0');
const utc = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
function budapest(d) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Budapest', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZoneName: 'longOffset' }).formatToParts(d).map(x => [x.type, x.value]));
  const off = (p.timeZoneName || 'GMT+01:00').replace('GMT', '') || '+00:00';
  return `${p.year}-${p.month}-${p.day}T${p.hour === '24' ? '00' : p.hour}:${p.minute}:${p.second}${off}`;
}
let TPL = null;
function templates() {
  if (TPL) return TPL;
  const root = process.env.LAMBDA_TASK_ROOT || process.cwd();
  const find = rel => [join(root, rel), join(process.cwd(), rel)].find(existsSync);
  const ctx = { window: {} }; vm.runInNewContext(readFileSync(find('src/templates.js'), 'utf8'), ctx);
  TPL = { 'AES-CC515C': ctx.window.TPL_AES, 'EVAM-IM415': ctx.window.TPL_H7, 'AIS-CC415': readFileSync(find('test/fixtures/CC415_TW.xml'), 'utf8') };
  return TPL;
}
let seq = 0;
function sample(kind) {
  const t = templates()[kind]; if (!t) throw new Error(`Ismeretlen minta: ${kind}. Választható: ${Object.keys(templates()).join(', ')}`);
  const d = new Date(); const g = randomUUID().toUpperCase();
  const pre = kind.startsWith('AES') ? 'EX' : kind.startsWith('AIS') ? 'IM' : 'H7';
  const lrn = (pre + utc(d).slice(2, 10).replace(/-/g, '') + String(Date.now() % 1e6 + seq++).padStart(6, '0')).slice(0, 22);
  let x = t.replace(/(<vp:MessageID>uuid:)[^<]+/, `$1${g}`).replace(/(<vp:Created>)[^<]+/, `$1${budapest(d)}`)
    .replace(/(<(?:\w+:)?LRN>)[^<]+/, `$1${lrn}`)
    .replace(/(<(?:\w+:)?preparationDateAndTime>)[^<]+/, `$1${utc(d)}`)
    .replace(/(<(?:\w+:)?presentationOfTheGoodsDateAndTime>)[^<]+/, `$1${utc(d)}`)
    .replace(/(<(?:\w+:)?UCR>)[^<]+/, `$1${('LX' + String(Date.now()).slice(-9) + 'CN')}`)
    .replace(/(<(?:\w+:)?messageIdentification>)[^<]+/, `$1${('M' + utc(d).replace(/[-:T]/g, '') + String(seq % 100).padStart(2, '0')).slice(0, 35)}`);
  return { guid: g, lrn, xml: x.replace(/\s*<!--[^>]*-->\n?/, '\n') };
}

const S = (props, req = []) => ({ type: 'object', properties: props, required: req, additionalProperties: false });
const str = d => ({ type: 'string', description: d });
export const TOOLS = [
  { name: 'statusz', description: 'A tesztpult állapota: tesztzár, NAV-végpont, profilok (felhasználó, csatorna, képviselt EORI, jelszó beállítva-e), Gemini-modellsorrend, letöltési mód.', inputSchema: S({}), annotations: { readOnlyHint: true } },
  { name: 'kapcsolatteszt', description: 'KKK2 ConnectionTest minden beállított felhasználóval a NAV ügyfél-tesztkörnyezetén.', inputSchema: S({}), annotations: { readOnlyHint: true } },
  { name: 'bejovo_uzenetek', description: 'A NAV-tól letöltött üzenetek egy napra (alap: a legutóbbi nap) szűrve és összesítve: nyugták, válaszok (pl. CC528C, CC516C, CC428, CCH10), hibák.', inputSchema: S({ nap: str('ÉÉÉÉHHNN, pl. 20261201'), csatorna: { type: 'string', enum: ['AES', 'AIS', 'EVAM'] }, tipus: str('Üzenettípus, pl. CC528C, Receive, VPFault'), sajat: { type: 'boolean', description: 'true: csak a tesztpult üzeneteire jött válaszok; false: csak a nem sajátok' }, kereses: str('GUID, LRN, MRN, eset vagy hibakód'), limit: { type: 'integer', minimum: 1, maximum: 500 } }), annotations: { readOnlyHint: true } },
  { name: 'uzenet', description: 'Egy letöltött üzenet részletei és nyers XML-je a NAV-azonosító (navId) alapján, vagy egy elküldött üzenet GUID-jára érkezett összes válasz.', inputSchema: S({ navId: str('A bejövő üzenet NAV-azonosítója'), guid: str('Az elküldött üzenet GUID-ja (MessageID); minden napon keres'), nyersXml: { type: 'boolean', description: 'A nyers XML is kell (alap: true navId-nál)' } }), annotations: { readOnlyHint: true } },
  { name: 'naplo', description: 'A KKK2-specifikáció szerinti kommunikációs napló egy napra, szűrhetően.', inputSchema: S({ nap: str('ÉÉÉÉHHNN; alap: ma'), kereses: str('Szűrés GUID-ra, LRN-re, hibakódra'), letoltesiSorokNelkul: { type: 'boolean', description: 'Az ismétlődő Download/Delete sorok elhagyása (alap: true)' }, limit: { type: 'integer', minimum: 1, maximum: 2000 } }), annotations: { readOnlyHint: true } },
  { name: 'futasok', description: 'A legutóbbi futások listája (regressziós, egyedi beküldés, terheléses).', inputSchema: S({}), annotations: { readOnlyHint: true } },
  { name: 'futas', description: 'Egy futás teljes képe: tételek, beküldési eredmény (status.ID), letöltött válaszok tételenként.', inputSchema: S({ runId: str('A futás azonosítója') }, ['runId']), annotations: { readOnlyHint: true } },
  { name: 'teendok', description: 'Válaszra váró NAV-üzenetek (CC460 okmánypótlás/áruvizsgálat, CC403 meghallgatás, CC560C, IM482).', inputSchema: S({}), annotations: { readOnlyHint: true } },
  { name: 'xml_minta', description: 'Sémán ellenőrzött mintaüzenet friss GUID-dal, LRN-nel és időbélyegekkel, módosításhoz és beküldéshez (felhasználó: a profilban beállított).', inputSchema: S({ tipus: { type: 'string', enum: ['AES-CC515C', 'AIS-CC415', 'EVAM-IM415'] } }, ['tipus']), annotations: { readOnlyHint: true } },
  { name: 'xml_ellenorzes', description: 'XSD-ellenőrzés a csatorna aktuális sémáival (AES 1.10, AIS 1.7, eKER 1.10, VPEnvelope). Nem küld semmit.', inputSchema: S({ xml: str('A teljes VPEnvelope XML') }, ['xml']), annotations: { readOnlyHint: true } },
  { name: 'xml_bekuldes', description: 'Egy XML beküldése a NAV KKK2 ügyfél-tesztkörnyezetébe (tesztzár, XSD-kapu, profilellenőrzés). A válaszokat a letöltő percenként rendeli hozzá; a bejovo_uzenetek vagy az uzenet eszközzel kérdezhetők le.', inputSchema: S({ xml: str('A teljes VPEnvelope XML, egyedi MessageID-val és LRN-nel'), eset: str('Teszteset azonosítója, pl. AIS-P01'), cimke: str('Futás címkéje'), sematolElterhet: { type: 'boolean', description: 'Negatív teszthez: sémahibás XML is elmegy (alap: false)' } }, ['xml']), annotations: { destructiveHint: false, openWorldHint: true } },
  { name: 'futas_inditasa', description: 'Több XML beküldése egy futásban, háttérben (legfeljebb 1000 tétel). Minden tételnek egyedi MessageID kell.', inputSchema: S({ tetelek: { type: 'array', minItems: 1, maxItems: 1000, items: S({ xml: { type: 'string' }, eset: { type: 'string' }, sematolElterhet: { type: 'boolean' } }, ['xml']) }, cimke: str('A futás címkéje') }, ['tetelek']), annotations: { openWorldHint: true } },
  { name: 'futas_leallitasa', description: 'Egy futás leállítása (a még el nem küldött tételek nem mennek ki).', inputSchema: S({ runId: str('A futás azonosítója') }, ['runId']), annotations: { destructiveHint: true } },
  { name: 'teendo_valasz', description: 'Válasz egy Teendőre: a válasz-XML (pl. CC446 okmánypótlás AttachmentEnvelope-ban, CCH07 meghallgatási válasz, CCH46, IM483) beküldése, és a teendő megjelölése elküldöttként.', inputSchema: S({ teendoId: str('A teendő azonosítója (a teendok eszköz key mezője)'), xml: str('A teljes válasz-XML') }, ['teendoId', 'xml']), annotations: { openWorldHint: true } },
  { name: 'ellenori_dontes', description: 'Ellenőri döntés rögzítése egy futás egy esetéhez (pl. számfejtési eltérés vizsgálata). A „vizsg” kivételével legalább egy mondatos indoklás kötelező.', inputSchema: S({ runId: str('A futás azonosítója'), eset: str('Az eset azonosítója'), eredmeny: { type: 'string', enum: ['vizsg', 'hibas', 'rendben', 'elvaras'], description: 'vizsg: vizsgálat alatt; hibas: a rendszer hibázott; rendben: az eltérés indokolt; elvaras: az elvárás volt hibás' }, ellenor: str('Az ellenőr neve'), indoklas: str('Indoklás') }, ['runId', 'eset', 'eredmeny', 'ellenor']), annotations: { destructiveHint: false } },
];

const CH = { AES: 'http://vam.gov.hu/AES', AIS: 'http://vam.gov.hu/AIS', EVAM: 'http://vam.gov.hu/EVAM' };
const fail = r => { throw new Error(typeof r.data === 'string' ? r.data : (r.data?.error || `HTTP ${r.status}`)); };

export async function runTool(name, a, origin) {
  switch (name) {
    case 'statusz': { const r = await call(apiStatus, origin, '/api/status'); return r.ok ? r.data : fail(r); }
    case 'kapcsolatteszt': { const r = await call(apiConn, origin, '/api/connection-test', { method: 'POST', body: {} }); return r.ok ? r.data : fail(r); }
    case 'bejovo_uzenetek': {
      const p = new URLSearchParams(); if (a.nap) p.set('day', a.nap); if (a.csatorna) p.set('channel', CH[a.csatorna]); if (a.tipus) p.set('type', a.tipus);
      if (a.sajat !== undefined) p.set('matched', a.sajat ? '1' : '0'); if (a.kereses) p.set('q', a.kereses);
      const r = await call(apiMsgs, origin, '/api/messages?' + p); if (!r.ok) fail(r);
      const { items, ...rest } = r.data; return { ...rest, items: items.slice(0, a.limit || 100) };
    }
    case 'uzenet': {
      if (!a.navId && !a.guid) throw new Error('navId vagy guid kell.');
      const first = await call(apiMsgs, origin, '/api/messages'); if (!first.ok) fail(first);
      const found = [];
      for (const day of first.data.days) {
        const p = new URLSearchParams({ day, q: a.navId || a.guid });
        const r = await call(apiMsgs, origin, '/api/messages?' + p); if (!r.ok) continue;
        found.push(...r.data.items.filter(x => a.navId ? x.navId === a.navId : [x.relatesTo, x.sentGuid].includes(String(a.guid).toLowerCase())));
        if (a.navId && found.length) break;
      }
      if (!found.length) return { talalat: 0, megjegyzes: a.guid ? 'Erre a GUID-ra még nem érkezett letöltött válasz. Ellenőrizd a naplót (Upload status.ID) és azt, hogy a letöltés aktív-e (statusz).' : 'Nincs ilyen üzenet.' };
      const raw = a.nyersXml ?? !!a.navId;
      if (raw) for (const x of found.slice(0, 10)) { const r = await call(apiMsgs, origin, '/api/messages/raw?key=' + encodeURIComponent(x.rawKey)); x.xml = r.ok ? String(r.data).slice(0, 60000) : null; }
      return { talalat: found.length, uzenetek: found.sort((p, q) => p.at - q.at) };
    }
    case 'naplo': {
      const r = await call(apiMisc, origin, '/api/log' + (a.nap ? '?day=' + encodeURIComponent(a.nap) : '')); if (!r.ok) fail(r);
      const q = (a.kereses || '').toLowerCase(); const nodl = a.letoltesiSorokNelkul !== false;
      const lines = r.data.lines.filter(l => (!q || l.toLowerCase().includes(q)) && !(nodl && /\[DL\] (Download|Delete)\b/.test(l) && !/hibás=[1-9]|status\.ID=(?!0\b)/.test(l)));
      return { nap: r.data.day, sorok: lines.slice(-(a.limit || 300)) };
    }
    case 'futasok': { const r = await call(apiRuns, origin, '/api/runs'); return r.ok ? r.data : fail(r); }
    case 'futas': { const r = await call(apiRuns, origin, '/api/runs/' + encodeURIComponent(a.runId)); return r.ok ? r.data : fail(r); }
    case 'teendok': { const r = await call(apiMisc, origin, '/api/inbox'); return r.ok ? r.data : fail(r); }
    case 'xml_minta': return sample(a.tipus);
    case 'xml_ellenorzes': { const r = await call(apiValidate, origin, '/api/validate', { method: 'POST', body: { xml: a.xml } }); return r.ok ? r.data : fail(r); }
    case 'xml_bekuldes': {
      const r = await call(apiSend, origin, '/api/send', { method: 'POST', body: { xml: a.xml, caseId: a.eset || 'MCP', label: a.cimke || 'MCP-beküldés', allowInvalid: !!a.sematolElterhet } });
      return r.data;                                                       // 422-nél is az ok (XSD-hibák, profilhiba) a hasznos válasz
    }
    case 'futas_inditasa': {
      const items = a.tetelek.map(t => ({ xml: t.xml, caseId: t.eset || 'MCP', allowInvalid: !!t.sematolElterhet, lrn: (t.xml.match(/<(?:\w+:)?LRN>([^<]+)</) || [])[1] || '' }));
      const r = await call(apiRuns, origin, '/api/runs', { method: 'POST', body: { items, label: a.cimke || 'MCP-futás', kind: 'mcp' } });
      return r.ok ? r.data : fail(r);
    }
    case 'futas_leallitasa': { const r = await call(apiRuns, origin, '/api/runs/' + encodeURIComponent(a.runId), { method: 'DELETE' }); return r.ok ? r.data : fail(r); }
    case 'teendo_valasz': {
      const s = await call(apiSend, origin, '/api/send', { method: 'POST', body: { xml: a.xml, caseId: 'TEENDO', label: 'Teendő-válasz (MCP)' } });
      if (!s.ok) return { elkuldve: false, ...s.data };
      const u = await call(apiMisc, origin, '/api/inbox/' + encodeURIComponent(a.teendoId), { method: 'POST', body: { status: 'elküldve', replyRunId: s.data.runId } });
      return { elkuldve: true, bekuldes: s.data, teendo: u.ok ? u.data : u.data?.error };
    }
    case 'ellenori_dontes': {
      const r = await call(apiMisc, origin, '/api/reviews?runId=' + encodeURIComponent(a.runId), { method: 'POST', body: { caseId: a.eset, res: a.eredmeny, who: a.ellenor, ind: a.indoklas || '' } });
      return r.ok ? r.data : fail(r);
    }
    default: throw Object.assign(new Error(`Ismeretlen eszköz: ${name}`), { rpc: -32602 });
  }
}

async function handle(msg, origin) {
  const { id, method, params = {} } = msg || {};
  const isReq = id !== undefined && id !== null;
  const ok = result => ({ jsonrpc: '2.0', id, result });
  const err = (code, message) => ({ jsonrpc: '2.0', id: isReq ? id : null, error: { code, message } });
  if (!msg || msg.jsonrpc !== '2.0' || typeof method !== 'string') return err(-32600, 'Érvénytelen JSON-RPC kérés.');
  if (!isReq) return null;                                                   // értesítés (pl. notifications/initialized)
  switch (method) {
    case 'initialize': return ok({
      protocolVersion: PROTOCOLS.includes(params.protocolVersion) ? params.protocolVersion : PROTOCOLS[0],
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: 'kkk2-tesztpult', title: 'KKK2 eVÁM TesztPult', version: VERSION },
      instructions: 'A KKK2 eVÁM TesztPult (NAV ügyfél-tesztkörnyezet, UAT) eszközei. Minden beküldés csak a NAV tesztkörnyezetébe megy (tesztzár), XSD-ellenőrzéssel. Beküldés előtt érdemes xml_ellenorzes-t futtatni; a válaszok percenként töltődnek le, az uzenet eszköz guid paraméterével kérdezhetők le. Beküldés, futásindítás, teendő-válasz és ellenőri döntés előtt kérd a felhasználó jóváhagyását.',
    });
    case 'ping': return ok({});
    case 'tools/list': return ok({ tools: TOOLS });
    case 'tools/call': {
      const t = TOOLS.find(x => x.name === params.name); if (!t) return err(-32602, `Ismeretlen eszköz: ${params.name}`);
      try {
        const out = await runTool(t.name, params.arguments || {}, origin);
        await log(`[MCP] ${t.name}${params.arguments?.runId ? '  run=' + params.arguments.runId : ''}${params.arguments?.eset ? '  eset=' + params.arguments.eset : ''}`);
        return ok({ content: [{ type: 'text', text: JSON.stringify(out, null, 1) }], structuredContent: out && typeof out === 'object' && !Array.isArray(out) ? out : { result: out } });
      } catch (e) {
        if (e.rpc) return err(e.rpc, e.message);
        await log(`[MCP] ${t.name}  hiba: ${String(e.message).slice(0, 200)}`);
        return ok({ content: [{ type: 'text', text: 'Hiba: ' + e.message }], isError: true });
      }
    }
    default: return err(-32601, `Nem támogatott metódus: ${method}`);
  }
}

export default async (req) => {
  const a = authorized(req);
  if (a === null) return json({ error: 'Az MCP-szerver nincs bekapcsolva (MCP_TOKEN környezeti változó, legalább 32 karakter).' }, 503);
  if (!a) return json({ error: 'Érvénytelen vagy hiányzó MCP-token.' }, 401);
  if (req.method === 'GET') return new Response(null, { status: 405, headers: { allow: 'POST' } });   // nincs szerver felőli adatfolyam
  if (req.method === 'DELETE') return new Response(null, { status: 204 });
  if (req.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } });
  let body; try { body = await req.json(); } catch { return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Hibás JSON.' } }, 400); }
  const origin = new URL(req.url).origin;
  if (Array.isArray(body)) { const out = (await Promise.all(body.map(m => handle(m, origin)))).filter(Boolean); return out.length ? json(out) : new Response(null, { status: 202 }); }
  const out = await handle(body, origin);
  return out ? json(out) : new Response(null, { status: 202 });
};
export const config = { path: ['/mcp', '/mcp/:token'], method: ['GET', 'POST', 'DELETE'] };
