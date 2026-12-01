// Gemini-hívás modell-láncolással: a modelleket költség szerinti sorrendben próbálja (legolcsóbb elöl),
// és ha egy nem érhető el (nincs hozzáférés, nem létezik, kvóta, túlterhelés, időtúllépés), a következővel folytatja.
import { env } from './config.mjs';
export const BASE = 'https://generativelanguage.googleapis.com/v1beta';

// Költségtakarékos sorrend (2026. december, 1 M token ár bemenet/kimenet): a legolcsóbb modell elöl, amely még
// megbízhatóan ad JSON-sémához kötött választ, olvas képet és PDF-et. A Gemini 4 modellek (1,5–4 USD bemenet)
// alapból nincsenek a láncban; GEMINI_MODELS-szel bekapcsolhatók.
export const DEFAULT_MODELS = [
  'gemini-3.5-flash-lite',  // 0,30 / 2,50 USD – a legolcsóbb, amivel még érdemes dolgozni (érvelés, kép, PDF)
  'gemini-3.1-flash-lite',  // 0,25 / 1,50 USD – a legolcsóbb, de gyengébb; tartalék, mielőtt drágább Flash jönne
  'gemini-3.8-flash',       // 0,75 / 3,75 USD – a legerősebb Flash; ha a Flash-Lite nem érhető el vagy hibázik
  'gemini-3.6-flash',       // 0,75 / 3,75 USD – előző generációs Flash, tartalék
];

// GEMINI_MODELS: vesszővel elválasztott saját sorrend. GEMINI_MODEL (régi): ha meg van adva, az kerül az élre.
export const isLegacy = m => /^gemini-(1|2)(\.|-)/i.test(m);

export function modelOrder() {
  const own = (env('GEMINI_MODELS') || '').split(',').map(s => s.trim()).filter(Boolean);
  const list = own.length ? own : DEFAULT_MODELS;
  const pin = env('GEMINI_MODEL');
  // Elavult (1.x, 2.x) modellt nem teszünk az élre, akkor sem, ha a GEMINI_MODEL még ezt tartalmazza.
  if (!pin || isLegacy(pin)) return list;
  return [pin, ...list.filter(m => m !== pin)];
}

export async function listModels(key) {
  const r = await fetch(`${BASE}/models?pageSize=1000`, { headers: { 'x-goog-api-key': key } });
  const j = await r.json().catch(() => ({}));
  if (r.status !== 200) { const e = new Error(j.error?.message || `HTTP ${r.status}`); e.status = r.status; throw e; }
  return (j.models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent')).map(m => m.name.replace('models/', ''));
}

// A sorrendből azok, amelyeket a kulcs lát. Ha a lista nem kérhető le, a teljes sorrendet próbálja.
export async function availableOrder(key) {
  const order = modelOrder();
  try { const have = new Set(await listModels(key)); const ok = order.filter(m => have.has(m)); return { order: ok.length ? ok : order, listed: true, all: [...have] }; }
  catch { return { order, listed: false, all: [] }; }
}

const fatal = (status, msg) => status === 401 || /API key not valid|API_KEY_INVALID|prepayment credits are depleted|billing|BILLING_DISABLED/i.test(msg || '');
// A projekt egészére érvényes hibák rövid, magyar magyarázata (minden modellnél ugyanaz, ezért nem próbál tovább)
export function explain(msg) {
  if (/prepayment credits are depleted/i.test(msg)) return 'A Gemini-projekt előre fizetett kerete elfogyott. A Google AI Studio-ban (ai.studio/projects) tölts fel keretet, vagy állíts be számlázást; utána újra működik. A kulcs maga érvényes.';
  if (/billing|BILLING_DISABLED/i.test(msg)) return 'A Gemini-projekthez nincs aktív számlázás. A Google AI Studio-ban állítsd be.';
  if (/API key not valid|API_KEY_INVALID/i.test(msg)) return 'A Gemini-kulcs érvénytelen. A Beállításokban ellenőrizd és mentsd az érvényes kulcsot.';
  return null;
}

// body: generateContent kéréstörzs. Visszaad: { model, json, attempts }
export async function generate(key, body, opts = {}) { return gen(key, body, { ...opts, raw: false }); }
// Nyers válasz (függvényhívásokhoz): { model, content, attempts } – a content a jelölt teljes tartalma (parts).
export async function generateRaw(key, body, opts = {}) { return gen(key, body, { ...opts, raw: true }); }
async function gen(key, body, { perModelMs = 120e3, deadline = Date.now() + 13 * 60e3, order = null, raw = false } = {}) {
  const models = order || (await availableOrder(key)).order;
  const attempts = [];
  for (const model of models) {
    const left = deadline - Date.now(); if (left < 3000) { attempts.push({ model, error: 'nem maradt idő' }); break; }
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), Math.min(perModelMs, left));
    try {
      const r = await fetch(`${BASE}/models/${encodeURIComponent(model)}:generateContent`, { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (r.status === 200 && raw) {
        const content = j.candidates?.[0]?.content;
        if (content?.parts?.length) return { model, content, attempts };
        attempts.push({ model, error: 'üres válasz' + (j.candidates?.[0]?.finishReason ? ' (' + j.candidates[0].finishReason + ')' : '') }); continue;
      }
      if (r.status === 200) {
        const txt = j.candidates?.[0]?.content?.parts?.filter(p => !p.thought).map(p => p.text || '').join('') || '';
        try { return { model, json: JSON.parse(txt), attempts }; }
        catch { attempts.push({ model, error: 'a válasz nem JSON' }); continue; }
      }
      const msg = j.error?.message || `HTTP ${r.status}`;
      attempts.push({ model, status: r.status, error: msg });
      if (fatal(r.status, msg)) break;
    } catch (e) { attempts.push({ model, error: e.name === 'AbortError' ? 'időtúllépés' : e.message }); }
    finally { clearTimeout(t); }
  }
  const why = explain(attempts.map(a => a.error).join(' '));
  const e = new Error(why ? why + ` (${attempts.length} modell próbálva)` : 'Egyik Gemini-modell sem adott használható választ: ' + attempts.map(a => `${a.model}: ${String(a.error).slice(0, 160)}`).join(' | '));
  e.attempts = attempts; throw e;
}
