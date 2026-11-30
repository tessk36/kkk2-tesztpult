// Gemini-hívás modell-láncolással: a modelleket erősség szerinti sorrendben próbálja,
// és ha egy nem érhető el (nincs hozzáférés, nem létezik, kvóta, túlterhelés, időtúllépés), a következővel folytatja.
import { env } from './config.mjs';
export const BASE = 'https://generativelanguage.googleapis.com/v1beta';

// Erősségi sorrend (2026. december): Artificial Analysis Intelligence Index és a Google besorolása alapján.
export const DEFAULT_MODELS = [
  'gemini-4-neon',        // 61 – Google: Carbon-szintű érvelés, gyorsabb (fizetős)
  'gemini-4-carbon',      // 59 – Google: „our strongest model”, leglassabb (fizetős)
  'gemini-4-hydrogen',    // 51–54 – gyors, olcsó, ingyenes keretben is
  'gemini-4-argon',       // 50
  'gemini-3.8-flash',     // a legerősebb Flash, ingyenes keretben is
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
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

const fatal = (status, msg) => status === 401 || /API key not valid|API_KEY_INVALID/i.test(msg || '');

// body: generateContent kéréstörzs. Visszaad: { model, json, attempts }
export async function generate(key, body, { perModelMs = 120e3, deadline = Date.now() + 13 * 60e3, order = null } = {}) {
  const models = order || (await availableOrder(key)).order;
  const attempts = [];
  for (const model of models) {
    const left = deadline - Date.now(); if (left < 3000) { attempts.push({ model, error: 'nem maradt idő' }); break; }
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), Math.min(perModelMs, left));
    try {
      const r = await fetch(`${BASE}/models/${encodeURIComponent(model)}:generateContent`, { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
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
  const e = new Error('Egyik Gemini-modell sem adott használható választ: ' + attempts.map(a => `${a.model}: ${a.error}`).join(' | '));
  e.attempts = attempts; throw e;
}
