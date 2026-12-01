// KKK2 webszolgáltatás (SOAP 1.1, Basic): ConnectionTest, Upload, Download, Delete.
// A végpont kizárólag a NAV ügyfél-tesztkörnyezete (tesztzár a config.mjs-ben).
import { XMLParser } from 'fast-xml-parser';
import { endpoint, password, USER_AGENT } from './config.mjs';
import { log } from './log.mjs';

const NS = 'http://soap.vam.gov.hu/KKK/messagehandler/1.0';
const parser = new XMLParser({ removeNSPrefix: true, ignoreAttributes: true, parseTagValue: false, isArray: n => ['Message', 'Status', 'string'].includes(n) });
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// A NAV hibakódjainak jelentése (KKK2 interfész-specifikáció).
export const STATUS_TEXT = {
  0: 'Sikeres', 506: 'Túl gyakori lekérdezés: üres letöltés után 60 másodpercet kell várni', 507: 'A felhasználó nem tagja a biztonsági csoportnak (éles felhasználó a teszten vagy fordítva)',
  508: 'Sikertelen hitelesítés', 510: 'Karbantartás miatt nem elérhető', 9506: 'Hibás boríték', 9507: 'Hibás üzenetazonosító', 9508: 'A feltöltő felhasználó nem egyezik a boríték From mezőjével',
  10507: 'Ilyen azonosítójú üzenet már van a rendszerben (újraküldéskor sikeresnek számít)', 10510: 'Az üzenet már törölve', 10516: 'Ez az üzenet még nem lett letöltve',
};

async function call(user, op, inner) {
  const url = endpoint();
  const pw = await password(user);
  if (!pw) throw Object.assign(new Error(`Nincs jelszó beállítva ehhez a felhasználóhoz: user:${user} (KKK2_PASS_${user}).`), { code: 'NO_PASSWORD' });
  const body = `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>${inner}</soap:Body></soap:Envelope>`;
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 25000);
  let res, text;
  try {
    res = await fetch(url, { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'text/xml; charset=utf-8', SOAPAction: `"${NS}/${op}"`, 'user-agent': USER_AGENT, authorization: 'Basic ' + Buffer.from(`${user}:${pw}`).toString('base64') }, body });
    text = await res.text();
  } catch (e) { throw Object.assign(new Error(`A KKK2 nem érhető el (${op}): ${e.name === 'AbortError' ? 'időtúllépés' : e.message}`), { code: 'NETWORK' }); }
  finally { clearTimeout(t); }
  if (res.status === 401) throw Object.assign(new Error('HTTP 401: sikertelen Basic hitelesítés.'), { code: 'AUTH' });
  const doc = parser.parse(text);
  const fault = doc?.Envelope?.Body?.Fault;
  if (fault) throw Object.assign(new Error(`SOAP-hiba (${op}): ${fault.faultstring || JSON.stringify(fault).slice(0, 300)}`), { code: 'SOAP_FAULT' });
  return doc?.Envelope?.Body?.[`${op}Response`] || {};
}
const st = s => ({ id: +(s?.ID ?? -1), message: s?.Message || STATUS_TEXT[+(s?.ID)] || '' });

export async function connectionTest(user) {
  await log(`ConnectionTest kezdete  user:${user}`);
  const r = await call(user, 'ConnectionTest', `<ConnectionTest xmlns="${NS}"/>`);
  const s = st(r.status); await log(`ConnectionTest vége  user:${user}  status.ID=${s.id}`); return s;
}

// Upload: a Message.ID a boríték MessageID-ja a "uuid:" előtag nélkül.
export async function upload(user, xml, tag = 'T1') {
  const m = xml.match(/<(?:\w+:)?MessageID>\s*uuid:([0-9a-fA-F-]{36})\s*<\//);
  if (!m) throw Object.assign(new Error('A borítékban nincs uuid: formátumú MessageID.'), { code: 'NO_ID' });
  const id = m[1];
  const content = Buffer.from(xml.replace(/^﻿/, ''), 'utf8').toString('base64');
  await log(`[${tag}] Upload kezdete  message.ID=${id}  user:${user}`);
  const r = await call(user, 'Upload', `<Upload xmlns="${NS}"><message><ID>${id}</ID><CreatedAt>${new Date().toISOString()}</CreatedAt><Content>${content}</Content></message></Upload>`);
  const s = st(r.status); await log(`[${tag}] Upload vége  message.ID=${id}  status.ID=${s.id}${s.id ? '  ' + s.message : ''}`);
  return { messageId: id, statusId: s.id, statusText: s.message, ok: s.id === 0 || s.id === 10507 };
}

export async function download(user, channel, max = 100) {
  const r = await call(user, 'Download', `<Download xmlns="${NS}"><channelName>${esc(channel)}</channelName><maxMessageCount>${max}</maxMessageCount></Download>`);
  const s = st(r.status);
  const msgs = (r.messages?.Message || []).map(x => ({ id: x.ID, createdAt: x.CreatedAt, xml: Buffer.from(String(x.Content || ''), 'base64').toString('utf8') }));
  await log(`[DL] Download  user:${user}  ${channel}  status.ID=${s.id}  üzenet=${msgs.length}`);
  return { status: s, messages: msgs };
}

export async function remove(user, ids) {
  if (!ids.length) return [];
  const r = await call(user, 'Delete', `<Delete xmlns="${NS}"><messageIDs>${ids.map(i => `<string>${esc(i)}</string>`).join('')}</messageIDs></Delete>`);
  const sts = (r.statuses?.Status || []).map(st);
  await log(`[DL] Delete  user:${user}  db=${ids.length}  hibás=${sts.filter(s => s.id && s.id !== 10510).length}`);
  return sts;
}
