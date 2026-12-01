// A boríték fejléce: ki küld (From), hová (To), kinek a nevében. A küldés csak beállított profillal mehet.
import { profiles, CHANNELS } from './config.mjs';
export function header(xml) {
  const g = n => (xml.match(new RegExp(`<(?:\\w+:)?${n}>\\s*([^<]+?)\\s*</`)) || [])[1] || '';
  return { messageId: g('MessageID').replace(/^uuid:/i, ''), from: g('From'), to: g('To'), onBehalfOf: g('OnBehalfOf'), type: g('MessageType') };
}
export async function resolveProfile(xml) {
  const h = header(xml);
  const user = h.from.replace(/^user:/i, '');
  const chan = Object.entries(CHANNELS).find(([, u]) => u === h.to);
  if (!chan) return { error: `Ismeretlen csatorna a To mezőben: ${h.to || '(üres)'}. Engedélyezett: ${Object.values(CHANNELS).join(', ')}.`, h };
  const p = (await profiles()).find(x => x.user === user && x.ch === chan[0]);
  if (!p) return { error: `Nincs beállított profil: user:${user} a(z) ${chan[0]} csatornán.`, h, user, channel: h.to };
  if (!p.pw) return { error: `A user:${user} jelszava nincs beállítva (KKK2_PASS_${user}).`, h, user, channel: h.to };
  return { profile: p, user, channel: h.to, h };
}
