// Egy kész XML-ből sablon: minden példány új GUID-ot, LRN-t és időbélyeget kap.
import { randomUUID } from 'node:crypto';
const pad = n => String(n).padStart(2, '0');
function localStamp(d) { // Europe/Budapest, időzóna-eltolással (a VPEnvelope Created mezőhöz)
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Budapest', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZoneName: 'longOffset' }).formatToParts(d).map(p => [p.type, p.value]));
  const off = (parts.timeZoneName || 'GMT+01:00').replace('GMT', '') || '+00:00';
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}.000${off}`;
}
const utc = d => d.toISOString().slice(0, 19);
const h7 = d => d.toISOString().replace(/[-:T]/g, '').slice(0, 14) + 'Z';

export function makeTemplate(xml) {
  return xml
    .replace(/(<(?:\w+:)?MessageID>\s*uuid:)[0-9a-fA-F-]{36}/, '$1__GUID__')
    .replace(/(<(?:\w+:)?Created>)[^<]+/, '$1__CREATED__')
    .replace(/(<(?:\w+:)?LRN>)([A-Za-z]{0,4})[^<]*/g, (m, a, p) => `${a}__LRN_${p || 'X'}__`)
    .replace(/(<(?:\w+:)?UCR>)[^<]+/g, '$1__UCR__')
    .replace(/(<referenceNumberUCR>)[^<]+/g, '$1__UCR__')
    .replace(/(<presentationOfTheGoodsDateAndTime>)[^<]+/, '$1__UTC__')
    .replace(/(<preparationDateAndTime>)[^<]+/, '$1__UTC__')
    .replace(/(<messageIdentification>)[^<]+/, '$1__MSGIDENT__');
}
let seq = 0;
// g: globálisan egyedi sorszám (terheléses teszt); nélküle idő alapú.
export function fill(tpl, i = 0, d = new Date(), g = null) {
  const guid = randomUUID().toUpperCase();
  const day = utc(d).slice(2, 10).replace(/-/g, '');
  const n = (Date.now() % 100000) * 10 + (seq++ % 10);
  const lrns = [];
  const xml = tpl
    .replace('__GUID__', guid)
    .replace('__CREATED__', localStamp(d))
    .replace(/__LRN_([A-Za-z]{0,4})__/g, (m, p) => { const l = (p + day + (g != null ? String(g % 1e8).padStart(8, '0') : String(n + i).padStart(8, '0'))).replace(/[^A-Za-z0-9]/g, '').slice(0, 22); lrns.push(l); return l; })
    .replace(/__UCR__/g, () => 'LX' + (g != null ? String(g % 1e9).padStart(9, '0') : String(n + i).slice(-9).padStart(9, '0')) + 'CN')
    .replace(/__UTC__/g, utc(d))
    .replace('__MSGIDENT__', 'M' + utc(d).replace(/[-:T]/g, '') + String(i % 100).padStart(2, '0'));
  return { xml, guid, lrn: lrns[0] || '' };
}
export { localStamp, h7 };
