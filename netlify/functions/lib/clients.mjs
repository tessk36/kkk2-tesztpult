// Élő tesztügyfél-nyilvántartás: a beküldött XML-ek feleiből épül, a NAV válaszai alapján jelöli,
// hogy egy azonosító (EORI) működik-e a tesztkörnyezetben.
import { XMLParser } from 'fast-xml-parser';
import { getJSON, setJSON, list } from './store.mjs';
const P = new XMLParser({ removeNSPrefix: true, ignoreAttributes: true, parseTagValue: false });
const EORI = /^(?:\d:)?([A-Z]{2}[0-9A-Z]{6,15})$/;
const SKIP = /^(VATIdentificationNumber|referenceNumber|ReferenceNumber|identifier|LRN|MRN|UCR|referenceNumberUCR|containerIdentificationNumber|AddresseeTaxId|messageIdentification|correlationIdentifier)$/;
const ROLE = { Exporter: 'exportőr', Importer: 'importőr', Declarant: 'nyilatkozattevő', Representative: 'képviselő', Consignor: 'feladó', Consignee: 'címzett', Carrier: 'fuvarozó', AdditionalSupplyChainActor: 'ellátási lánc', Authorisation: 'engedélyes', PersonPayingCustomsDuty: 'vámfizető', Buyer: 'vevő', Seller: 'eladó', OnBehalfOf: 'képviselt (boríték)' };

// Felek kinyerése: minden EORI-szerű érték a legközelebbi ismert szülőelem szerepkörével.
export function partiesOf(xml) {
  const out = new Map(); let doc; try { doc = P.parse(xml); } catch { return []; }
  const ob = (xml.match(/<(?:\w+:)?OnBehalfOf>\s*eori:([A-Z]{2}[0-9A-Z]{6,15})/i) || [])[1]; if (ob) out.set(ob.toUpperCase(), new Set(['képviselt (boríték)']));
  const walk = (o, path) => {
    if (o && typeof o === 'object') { for (const [k, v] of Object.entries(o)) (Array.isArray(v) ? v : [v]).forEach(x => walk(x, [...path, k])); return; }
    const key = path[path.length - 1] || ''; if (SKIP.test(key)) return;
    const m = String(o ?? '').trim().match(EORI); if (!m || !/^(HU|[A-Z]{2}\d)/.test(m[1])) return;
    const r = [...path].reverse().map(p => ROLE[p] || (/holderOf/i.test(p) ? 'engedélyes' : null)).find(Boolean); if (!r) return;
    const e = m[1]; if (!out.has(e)) out.set(e, new Set()); out.get(e).add(r);
  };
  walk(doc, []);
  return [...out].map(([eori, roles]) => ({ eori, roles: [...roles] }));
}

async function upd(eori, f) { const k = `cl/${eori}`; const c = (await getJSON(k)) || { eori, roles: {}, channels: [], uses: 0, firstAt: Date.now(), verdict: 'ismeretlen', evidence: [] }; f(c); await setJSON(k, c); return c; }

// Beküldéskor: felek felvétele, és a GUID → felek hivatkozás a válaszok kiértékeléséhez.
export async function recordSent(xml, guid, channel) {
  const ps = partiesOf(xml); const ch = (channel || '').split('/').pop();
  for (const p of ps) await upd(p.eori, c => { c.uses++; c.lastAt = Date.now(); if (ch && !c.channels.includes(ch)) c.channels.push(ch); for (const r of p.roles) c.roles[r] = (c.roles[r] || 0) + 1; });
  if (guid) await setJSON(`clref/${guid.toLowerCase()}`, { parties: ps.map(p => p.eori), channel: ch, at: Date.now() });
  return ps;
}

const ACCEPT = /^(CC528C|CC529C|CC428|CC429|IM428|IM429)$/;
const EORI_RULE = /R0940|R0995|R0840|R0841|R0842|Hib[aá]s EORI|Hibás érték/i;
// Válasz kiértékelése: elutasításnál az EORI-hibák „érvénytelen”, elfogadásnál a beküldés felei „működik”.
export async function recordResponse(r) {
  const errs = r.errors || []; const bad = new Set();
  errs.forEach((e, i) => { const m = e.match(/^(?:originalAttributeValue|OriginalAttributeValue)=(?:\d:)?([A-Z]{2}[0-9A-Z]{6,15})$/); if (!m) return;
    const near = errs.slice(Math.max(0, i - 4), i + 3).join(' '); if (EORI_RULE.test(near) || /identificationNumber|holderOf|Identification/i.test(near)) bad.add(m[1]); });
  errs.forEach(e => { const m = e.match(/(?:Hib[aá]s EORI [eé]rt[eé]k|Hibás érték):\s*([A-Z]{2}[0-9A-Z]{6,15})/i); if (m) bad.add(m[1]); });
  const rule = id => { const i = errs.findIndex(e => e.includes(id)); const w = errs.slice(Math.max(0, i - 3), i + 3).join(' '); return (w.match(/R0\d{3}/) || [])[0] || 'INV_VAL'; };
  for (const e of bad) await upd(e, c => { c.verdict = 'érvénytelen'; c.evidence.unshift({ at: r.downloadedAt || Date.now(), type: r.type, rule: rule(e), guid: r.relatesTo }); c.evidence = c.evidence.slice(0, 10); });
  if (ACCEPT.test(r.type || '') && r.relatesTo) {
    const ref = await getJSON(`clref/${r.relatesTo.toLowerCase()}`);
    for (const e of ref?.parties || []) await upd(e, c => { if (c.verdict !== 'érvénytelen' || (c.evidence[0]?.at || 0) < (r.downloadedAt || 0)) c.verdict = 'működik'; c.evidence.unshift({ at: r.downloadedAt || Date.now(), type: r.type, rule: 'elfogadva', guid: r.relatesTo, mrn: r.mrn }); c.evidence = c.evidence.slice(0, 10); });
  }
  return [...bad];
}

export async function allClients() { const out = []; for (const k of await list('cl/')) { const c = await getJSON(k); if (c) out.push(c); } return out.sort((a, b) => (b.lastAt || b.firstAt) - (a.lastAt || a.firstAt)); }

// Kezdő ismeretek a 2026.12.01-i UAT-próbákból (elfogadott és elutasított beküldések).
export const SEED = [
  { eori: 'HU0001092419', verdict: 'működik', roles: ['exportőr', 'nyilatkozattevő', 'importőr'], channels: ['AES', 'AIS'], note: 'AES CC528C (26HU14001A0AA7AXB6), AIS CC428 (26HU12100A0BE1AJR5)' },
  { eori: 'HU0001087662', verdict: 'működik', roles: ['képviselő', 'képviselt (boríték)'], channels: ['AES', 'AIS', 'EVAM'], note: 'AES CC528C, AIS CC428' },
  { eori: 'HU0000025797', verdict: 'működik', roles: ['feladó', 'ellátási lánc'], channels: ['AES'], note: 'AES CC528C' },
  { eori: 'HU0002165253', verdict: 'érvénytelen', roles: ['nyilatkozattevő'], channels: ['AES'], note: 'CC556C R0940' },
  { eori: 'HU0002143699', verdict: 'érvénytelen', roles: ['képviselő'], channels: ['AES'], note: 'CC556C R0995' },
  { eori: 'HU0002165633', verdict: 'érvénytelen', roles: ['engedélyes', 'képviselő'], channels: ['AES', 'AIS'], note: 'CC556C R0995' },
  { eori: 'HU0001093652', verdict: 'érvénytelen', roles: ['fuvarozó'], channels: ['AES'], note: 'CC556C R0840' },
  { eori: 'HU0000008828', verdict: 'érvénytelen', roles: ['címzett', 'importőr'], channels: ['AES', 'AIS'], note: 'CC556C R0840' },
  { eori: 'HU0000005582', verdict: 'érvénytelen', roles: ['nyilatkozattevő', 'engedélyes'], channels: ['AIS'], note: 'CD916 INV_VAL' },
  { eori: 'HU0001062018', verdict: 'ismeretlen', roles: ['importőr', 'nyilatkozattevő', 'vámfizető'], channels: ['EVAM'], note: 'H7 IM416: nem kifogásolta, elfogadott H7 még nincs' },
];
export async function seed() {
  let n = 0; for (const s of SEED) { const k = `cl/${s.eori}`; if (await getJSON(k)) continue; n++;
    await setJSON(k, { eori: s.eori, roles: Object.fromEntries(s.roles.map(r => [r, 1])), channels: s.channels, uses: 0, firstAt: Date.parse('2026-12-01T00:00:00Z'), verdict: s.verdict, evidence: [{ at: Date.parse('2026-12-01T02:00:00Z'), type: 'UAT-próba', rule: s.note }] }); }
  return n;
}
