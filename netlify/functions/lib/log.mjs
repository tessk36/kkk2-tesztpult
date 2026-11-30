// Kommunikációs napló a KKK2 előírása szerinti időbélyeggel (ÉÉÉÉ.HH.NN. óó:pp:mm), budapesti idő szerint.
import { store, rid } from './store.mjs';
const fmt = new Intl.DateTimeFormat('hu-HU', { timeZone: 'Europe/Budapest', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
export function stamp(d = new Date()) {
  const p = Object.fromEntries(fmt.formatToParts(d).map(x => [x.type, x.value]));
  return `${p.year}.${p.month}.${p.day}. ${p.hour}:${p.minute}:${p.second}`;
}
const SECRET = /(Authorization:\s*Basic\s+)\S+|(password|jelsz[oó]|api[-_]?key)\s*[:=]\s*\S+/gi;
export async function log(line, d = new Date()) {
  const clean = String(line).replace(SECRET, (m, a, b) => (a ? a + '***' : b + '=***'));
  const day = stamp(d).slice(0, 11).replace(/\./g, '').trim();
  await store().set(`log/${day}/${d.getTime().toString().padStart(14, '0')}-${rid()}`, `${stamp(d)}  ${clean}`);
}
export async function readLog(day) {
  const s = store(); const { blobs } = await s.list({ prefix: `log/${day}/` });
  const keys = blobs.map(b => b.key).sort().slice(-2000);
  return Promise.all(keys.map(k => s.get(k)));
}
