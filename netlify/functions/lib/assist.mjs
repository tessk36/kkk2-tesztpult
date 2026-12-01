// AI-segéd: Gemini függvényhívásos ciklus a tesztpult (csak olvasó) és az openinfnav eszközeivel.
// A NAV felé semmit nem küld: XML-t csak javasol (javaslat_xml), a beküldést a felhasználó hagyja jóvá a felületen.
import { TOOLS, runTool } from '../mcp.mjs';
import { callOpeninf } from './openinf.mjs';
import { generateRaw } from './gemini.mjs';
import { validate } from './xsd.mjs';

const READ = ['statusz', 'bejovo_uzenetek', 'uzenet', 'naplo', 'futasok', 'futas', 'teendok', 'xml_minta', 'xml_ellenorzes'];
const str = d => ({ type: 'string', description: d });
const OPENINF = [
  { name: 'oi_kb_kereses', remote: 'kb_kereses', description: 'NAV váminformatikai tudásbázis (KKK2, AES, AIS, eVÁM/H7, NCTS, TARIC specifikációk, szabálykódok, mezőleírások) teljes szöveges keresése. Forrás-URL-t ad.', parameters: { type: 'object', properties: { kerdes: str('A keresett kifejezés, pl. „R0995 szabály”, „CC415 natureOfTransaction”'), darab: { type: 'integer', description: 'Találatok száma (1–20)' } }, required: ['kerdes'] } },
  { name: 'oi_kb_dokumentum', remote: 'kb_dokumentum', description: 'Egy tudásbázis-dokumentum részlete docId alapján; a kerdes paraméterrel a dokumentumon belül keres.', parameters: { type: 'object', properties: { docId: str('A kb_kereses találatának docId-ja'), kerdes: str('Keresés a dokumentumon belül'), szakasz: str('Szakaszcím-részlet'), max_karakter: { type: 'integer', description: 'Legfeljebb ennyi karakter (alap 12000)' } }, required: ['docId'] } },
  { name: 'oi_sema_kereses', remote: 'sema_kereses', description: 'A KKK2 sémajegyzékben keres (üzenettípus, csatorna): verzió, érvényesség, XSD-cím.', parameters: { type: 'object', properties: { kifejezes: str('Pl. CC515C, IM415, AIS') }, required: ['kifejezes'] } },
  { name: 'oi_torzsadat_kereses', remote: 'torzsadat_kereses', description: 'Élő NAV törzsadat-táblák (AIS, AES, ECS, EV, NCTS) keresése: kódlisták, vámhivatalok, országkódok, TARIC, intézkedések.', parameters: { type: 'object', properties: { kifejezes: str('Keresett érték'), fajl: str('Táblanév, pl. AIS_orszag_kodok, AES_vamhivatalok'), oszlop: str('Oszlopnév'), tipus: str('AIS, AES, ECS, EV, NCTS-P5, NCTS-P6 (alap: AIS)'), pontos: { type: 'boolean', description: 'Teljes cellaegyezés' }, max: { type: 'integer', description: 'Legfeljebb ennyi sor' } } } },
  { name: 'oi_arfolyam', remote: 'arfolyam', description: 'Vámértékhez alkalmazandó árfolyam a NAV törzsadatból.', parameters: { type: 'object', properties: { deviza: str('Pénznem(ek) vesszővel, pl. EUR,USD') } } },
];
const PROPOSE = { name: 'javaslat_xml', description: 'Kész (javított vagy új) XML átadása a felhasználónak a felületen. A rendszer XSD-vel ellenőrzi, és megmutatja; beküldeni CSAK a felhasználó tudja, jóváhagyás után. Mindig a teljes VPEnvelope XML-t add meg.', parameters: { type: 'object', properties: { xml: str('A teljes VPEnvelope XML'), leiras: str('Röviden: mit változtattál és miért (felsorolásszerűen)') }, required: ['xml', 'leiras'] } };

// A Gemini-séma az OpenAPI egy részhalmaza: a nem támogatott kulcsokat elhagyjuk.
function clean(s) {
  if (!s || typeof s !== 'object') return s;
  const o = {}; for (const k of ['type', 'description', 'enum', 'properties', 'required', 'items', 'minimum', 'maximum', 'minItems', 'maxItems']) if (s[k] !== undefined) o[k] = s[k];
  if (o.properties) { o.properties = Object.fromEntries(Object.entries(o.properties).map(([k, v]) => [k, clean(v)])); if (!Object.keys(o.properties).length) delete o.properties; }
  if (o.items) o.items = clean(o.items);
  if (o.required && !o.required.length) delete o.required;
  return o;
}
export function declarations() {
  const own = TOOLS.filter(t => READ.includes(t.name)).map(t => ({ name: t.name, description: t.description, ...(Object.keys(t.inputSchema.properties || {}).length ? { parameters: clean(t.inputSchema) } : {}) }));
  return [...own, ...OPENINF.map(({ remote, ...d }) => d), PROPOSE];
}

const SYSTEM = `Te a „KKK2 eVÁM TesztPult” AI-segédje vagy. A tesztpult vámügyi XML-eket (AES CC515C, AIS CC415, eVÁM H7 IM415 stb.) küld a NAV KKK2 ügyfél-tesztkörnyezetébe (UAT), és letölti a válaszokat.
Mindig magyarul, tömören és pontosan válaszolj; a lényeg legyen elöl. Használj rövid felsorolást, ha több lépés vagy tétel van.
Szabályok:
- Ne találj ki kódot, szabályt, EORI-t vagy hibaokot. Amit nem tudsz, nézd meg az eszközökkel: a tesztpult adatai (bejovo_uzenetek, uzenet, naplo, futas, teendok, statusz), az XSD (xml_ellenorzes), a NAV tudásbázis és törzsadatok (oi_* eszközök). Ha a tudásbázist használtad, add meg a forrás URL-jét.
- NAV-hibakódnál (pl. R0995, C0843, errorPointer) keresd meg a szabály leírását az oi_kb_kereses eszközzel, és mondd meg, melyik mezőt hogyan kell javítani.
- XML javításakor a teljes XML-t javítsd, futtasd rá az xml_ellenorzes-t, és ha rendben van (vagy a maradék hibát megmagyarázod), add át a javaslat_xml eszközzel. Az XML-t ne írd bele a szöveges válaszba.
- Beküldeni, futást indítani vagy teendőre válaszolni nem tudsz. Ne állítsd, hogy bármit elküldtél. A beküldést a felhasználó a javaslat kártyáján a „Jóváhagyom és beküldöm” gombbal teheti meg.
- Jelszót, tokent, API-kulcsot soha ne kérj és ne írj ki.
- A tesztkörnyezetben ismert érvényes EORI-k: HU0001092419 (exportőr/importőr/nyilatkozattevő), HU0001087662 (képviselő, status 2), HU0000025797. Érvénytelenek: HU0002165253, HU0002143699, HU0002165633, HU0001093652, HU0000008828.`;

const cut = (v, n = 24000) => { const s = JSON.stringify(v ?? null); return s.length > n ? { csonkolva: true, eleje: s.slice(0, n) } : v; };

// input: { message, history:[{role:'user'|'model', text}], context:{oldal, xml, megjegyzes} }
export async function assist(key, input, { origin, order, onStep = async () => {}, maxSteps = 8, deadline = Date.now() + 13 * 60e3 } = {}) {
  const ctx = input.context || {};
  const ctxTxt = [`Aktuális oldal: ${ctx.oldal || 'ismeretlen'}.`, ctx.megjegyzes ? `Az oldalon látható állapot:\n${String(ctx.megjegyzes).slice(0, 6000)}` : '', ctx.xml ? `Az oldalon lévő XML (a felhasználó erre hivatkozhat „ez az XML”-ként):\n${String(ctx.xml).slice(0, 80000)}` : ''].filter(Boolean).join('\n\n');
  const contents = [];
  for (const h of (input.history || []).slice(-12)) if (h && h.text) contents.push({ role: h.role === 'model' ? 'model' : 'user', parts: [{ text: String(h.text).slice(0, 8000) }] });
  contents.push({ role: 'user', parts: [{ text: (ctxTxt ? `[Kontextus]\n${ctxTxt}\n\n[Kérdés]\n` : '') + String(input.message || '').slice(0, 8000) }] });
  const tools = [{ functionDeclarations: declarations() }];
  const used = []; const proposals = []; let model = null; let skipped = [];
  for (let step = 0; step < maxSteps; step++) {
    const r = await generateRaw(key, { systemInstruction: { parts: [{ text: SYSTEM }] }, contents, tools, generationConfig: { temperature: 0.2 } }, { order: model ? [model] : order, deadline });
    if (!model) { model = r.model; skipped = r.attempts; }
    contents.push(r.content);
    const calls = r.content.parts.filter(p => p.functionCall);
    if (!calls.length) {
      const text = r.content.parts.filter(p => p.text && !p.thought).map(p => p.text).join('').trim();
      return { text: text || (proposals.length ? 'Elkészült a javaslat, lent látod.' : 'Nem kaptam szöveges választ.'), tools: used, proposals, model, skipped };
    }
    const responses = [];
    for (const p of calls) {
      const { name, args = {} } = p.functionCall; let out;
      await onStep({ tool: name, step });
      try {
        if (name === 'javaslat_xml') {
          const v = await validate(String(args.xml || ''));
          proposals.push({ xml: String(args.xml || ''), leiras: String(args.leiras || ''), xsd: { valid: v.valid, message: v.message, errors: (v.errors || []).slice(0, 8) } });
          out = { rogzitve: true, xsdErvenyes: v.valid, xsdHibak: (v.errors || []).slice(0, 5), megjegyzes: 'A felhasználó a felületen látja; beküldeni csak ő tudja.' };
        } else if (READ.includes(name)) out = await runTool(name, args, origin);
        else { const oi = OPENINF.find(t => t.name === name); if (!oi) throw new Error('Ismeretlen eszköz: ' + name); out = await callOpeninf(oi.remote, oi.remote === 'kb_dokumentum' ? { max_karakter: 12000, ...args } : args); }
        used.push({ tool: name, ok: true });
      } catch (e) { out = { hiba: e.message }; used.push({ tool: name, ok: false, error: e.message.slice(0, 200) }); }
      responses.push({ functionResponse: { name, response: { result: cut(out) } } });
    }
    contents.push({ role: 'user', parts: responses });
  }
  return { text: 'A kérdés túl sok lépést igényelt; próbáld szűkebben megfogalmazni. Ami eddig kiderült, a használt eszközöknél látszik.', tools: used, proposals, model, skipped };
}
