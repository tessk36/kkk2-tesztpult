// XSD-ellenőrzés a csatorna aktuális sémáival (xmllint WebAssembly-ben, natív függőség nélkül).
import { validateXML } from 'xmllint-wasm';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
// Netlify-on az included_files a függvény mellé kerül; helyben a forrásfa.
const ROOTS = [join(here, '..', 'schemas'), join(process.cwd(), 'netlify', 'functions', 'schemas')];
const root = ROOTS.find(existsSync);

const SETS = {
  'http://schemas.nav.gov.hu/AIS/': 'ais',
  'http://ecs.dgtaxud.ec': 'aes',
  'http://schemas.nav.gov.hu/EVAM/': 'eker',
};
const cache = {};
function schemaSet(dir) {
  if (cache[dir]) return cache[dir];
  const p = join(root, dir);
  cache[dir] = readdirSync(p).filter(f => f.endsWith('.xsd')).map(f => ({ fileName: f, contents: readFileSync(join(p, f), 'utf8') }));
  return cache[dir];
}

// Megkeresi a borítékban a szakmai üzenetet (első elem a csatorna névterében), és önálló dokumentumként adja vissza.
export function extractBusiness(xml) {
  const decls = {};
  for (const m of xml.matchAll(/xmlns(?::([\w.-]+))?="([^"]+)"/g)) decls[m[1] || ''] = m[2];
  const re = /<(?:([\w.-]+):)?([A-Z]{2,3}\d{2,3}[A-Z]?|CCH\d{2}|IMH\d{2})(?=[\s>/])/g;
  for (const m of xml.matchAll(re)) {
    const prefix = m[1] || '', name = m[2];
    const ns = (() => { const tag = xml.slice(m.index, xml.indexOf('>', m.index)); const own = tag.match(prefix ? new RegExp(`xmlns:${prefix}="([^"]+)"`) : /xmlns="([^"]+)"/); return own ? own[1] : decls[prefix]; })();
    const set = Object.entries(SETS).find(([k]) => ns && ns.startsWith(k));
    if (!set) continue;
    const close = `</${prefix ? prefix + ':' : ''}${name}>`;
    const end = xml.lastIndexOf(close);
    if (end < 0) continue;
    let frag = xml.slice(m.index, end + close.length);
    const head = frag.slice(0, frag.indexOf('>'));
    if (prefix && !head.includes(`xmlns:${prefix}=`)) frag = frag.replace(`<${prefix}:${name}`, `<${prefix}:${name} xmlns:${prefix}="${ns}"`);
    return { name, ns, dir: set[1], xml: '<?xml version="1.0" encoding="UTF-8"?>\n' + frag };
  }
  return null;
}

export async function validate(xml) {
  xml = xml.replace(/^\uFEFF/, '').replace(/^<\?xml[^>]*\?>/, '<?xml version="1.0" encoding="UTF-8"?>');
  const env = await validateXML({ xml: [{ fileName: 'envelope.xml', contents: xml }], schema: [{ fileName: 'VPEnvelope.xsd', contents: readFileSync(join(root, 'kkk2', 'VPEnvelope.xsd'), 'utf8') }] }).catch(e => ({ valid: false, errors: [{ message: String(e) }] }));
  const biz = extractBusiness(xml);
  if (!biz) return { valid: false, message: null, errors: [{ message: 'A borítékban nem található ismert csatornájú szakmai üzenet (AES, AIS, EVAM).' }], envelope: env.valid };
  const set = schemaSet(biz.dir);
  const main = set.find(f => f.fileName === `${biz.name}.xsd`);
  if (!main) return { valid: false, message: biz.name, errors: [{ message: `Nincs séma ehhez az üzenethez: ${biz.name}` }], envelope: env.valid };
  const res = await validateXML({ xml: [{ fileName: `${biz.name}.xml`, contents: biz.xml }], schema: [main], preload: set.filter(f => f !== main) });
  const errors = [...(env.valid ? [] : (env.errors || []).map(e => ({ message: 'Boríték: ' + (e.message || e.rawMessage) }))), ...(res.errors || []).map(e => ({ message: e.message || e.rawMessage, line: e.loc?.lineNumber }))];
  return { valid: env.valid && res.valid, message: biz.name, schema: biz.dir, errors };
}
