// A letöltött NAV-üzenetek feldolgozása: kapcsolás a beküldéshez (RelatesTo, LRN, MRN), és a fontos mezők kiolvasása.
import { XMLParser } from 'fast-xml-parser';
const p = new XMLParser({ removeNSPrefix: true, ignoreAttributes: false, attributeNamePrefix: '@', parseTagValue: false });

function walk(o, fn, path = []) { if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { if (Array.isArray(v)) v.forEach(x => { fn(k, x, path); walk(x, fn, [...path, k]); }); else { fn(k, v, path); walk(v, fn, [...path, k]); } } }
const text = v => (v && typeof v === 'object') ? (v['#text'] ?? '') : (v ?? '');

export function parseResponse(xml) {
  const d = p.parse(xml);
  const env = d.VPEnvelope || {};
  const h = env.Header || {};
  const relatesTo = String(text(h.RelatesTo) || '').replace(/^uuid:/i, '').toLowerCase();
  const msgType = String(text(h.MessageType) || '');
  const body = env.Body || {};
  const root = Object.keys(body).find(k => !k.startsWith('@')) || '';
  const out = { type: root, msgType, relatesTo, messageId: String(text(h.MessageID) || '').replace(/^uuid:/i, '').toLowerCase(), lrn: '', mrn: '', errors: [], amounts: {}, docs: [], notification: null };
  if (root === 'Receipt') out.type = String(text(body.Receipt?.Event) || 'Receipt');         // Receive / Delivery
  if (root === 'Fault') { const f = body.Fault || {}; out.type = 'VPFault'; const code = [text(f.Code?.Value ?? f.Code), text(f.Code?.Subcode?.Value)].filter(x => x && typeof x !== 'object').join('/'); out.errors.push(code || 'Fault'); if (f.Text) out.errors.push(String(text(f.Text))); }
  walk(body, (k, v, path) => {
    const t = String(text(v)).trim();
    if (k === 'LRN' && t && !out.lrn) out.lrn = t;
    if ((k === 'MRN' || k === 'EVAM_ID') && t && !out.mrn) out.mrn = t;
    if (/^(errorCode|errorPointer|errorReason|ErrorCode|ErrorPointer|ErrorReason|ErrorType|ErrorText|errorText|functionalErrorCode|originalAttributeValue|OriginalAttributeValue)$/.test(k) && t) out.errors.push(`${k}=${t}`);
    if ((k === 'errorMessage' || k === 'ErrorMessage') && v && (!v['@lang'] || v['@lang'] === 'hu')) { const s = String(text(v)).trim(); if (s) out.errors.push(`üzenet=${s}`); }
    if (/^(dutyAmount|taxAmount|exciseAmount|handlingFeeAmount|defaultInterest)$/.test(k) && t) out.amounts[k] = +t;
    if (k === 'notificationType' && t) out.notification = t;
    if (k === 'RequestedDocuments' && v && typeof v === 'object') out.docs.push({ type: text(v.type), ref: text(v.referenceNumber), desc: text(v.description) });
  });
  return out;
}
