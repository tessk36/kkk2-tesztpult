// Gemini: kulcsellenőrzés és jegyzőkönyvi értékelés. A kulcs a GEMINI_API_KEY környezeti változóban van.
import { guard, json } from './lib/auth.mjs';
import { env } from './lib/config.mjs';
import { log } from './lib/log.mjs';
const BASE = 'https://generativelanguage.googleapis.com/v1beta';
export default async (req) => {
  const g = guard(req); if (g) return g;
  const part = new URL(req.url).pathname.split('/')[2];
  const b = await req.json().catch(() => ({}));
  if (part === 'gemini-check') {
    const key = (b.key || '').trim() || env('GEMINI_API_KEY');                 // a megadott kulcsot nem tároljuk
    if (!key) return json({ state: 'nincs kulcs', detail: 'Add meg a kulcsot, vagy állítsd be a GEMINI_API_KEY változót.' });
    try { const r = await fetch(`${BASE}/models?pageSize=100`, { headers: { 'x-goog-api-key': key } }); const j = await r.json().catch(() => ({}));
      if (r.status === 200) { const models = (j.models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent')).map(m => m.name.replace('models/', '')); return json({ state: 'érvényes', models, fromEnv: !b.key }); }
      return json({ state: r.status === 400 || r.status === 403 ? 'érvénytelen' : 'hiba', detail: j.error?.message || `HTTP ${r.status}` });
    } catch (e) { return json({ state: 'hálózati hiba', detail: e.message }); }
  }
  if (part === 'ai-evaluate') {
    const key = env('GEMINI_API_KEY'), model = b.model || env('GEMINI_MODEL');
    if (!key || !model) return json({ error: 'A GEMINI_API_KEY és a GEMINI_MODEL környezeti változó kell (a modell nevét a kulcsellenőrzés listázza).' }, 400);
    const body = { systemInstruction: { parts: [{ text: String(b.prompt || '').slice(0, 8000) }] }, contents: [{ role: 'user', parts: [{ text: JSON.stringify(b.input || {}).slice(0, 200000) }] }], generationConfig: { responseMimeType: 'application/json', responseSchema: b.schema, temperature: 0.2 } };
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 9000);
    try { const r = await fetch(`${BASE}/models/${encodeURIComponent(model)}:generateContent`, { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body) });
      const j = await r.json(); if (r.status !== 200) return json({ error: j.error?.message || `HTTP ${r.status}` }, 502);
      const txt = j.candidates?.[0]?.content?.parts?.map(p => p.text).join('') || '';
      let out; try { out = JSON.parse(txt); } catch { return json({ error: 'A modell válasza nem JSON.', raw: txt.slice(0, 2000) }, 502); }
      if (typeof out.osszegzes !== 'string' || !Array.isArray(out.elteresek)) return json({ error: 'A válasz nem felel meg a sémának.', raw: out }, 502);
      await log(`AI-értékelés  modell=${model}  eltérés=${out.elteresek.length}`); return json(out);
    } catch (e) { return json({ error: e.name === 'AbortError' ? 'A Gemini nem válaszolt időben.' : e.message }, 504); } finally { clearTimeout(t); }
  }
  if (part === 'ai-invoice') {
    // Számla kiolvasása képből/PDF-ből/szövegből, vagy tesztszámla generálása. Csak teszt- vagy anonimizált számla!
    const key = env('GEMINI_API_KEY'), model = env('GEMINI_MODEL');
    if (!key || !model) return json({ error: 'A GEMINI_API_KEY és a GEMINI_MODEL környezeti változó kell.' }, 400);
    const parts = [{ text: String(b.prompt || '').slice(0, 30000) }];
    if (b.data && b.mime) {
      if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(b.mime)) return json({ error: 'Csak JPG, PNG, WebP vagy PDF tölthető fel.' }, 400);
      if (b.data.length > 6e6) return json({ error: 'A fájl túl nagy (legfeljebb kb. 4 MB).' }, 400);
      parts.push({ inline_data: { mime_type: b.mime, data: b.data } });
    }
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 9500);
    try { const r = await fetch(`${BASE}/models/${encodeURIComponent(model)}:generateContent`, { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { responseMimeType: 'application/json', temperature: b.mode === 'generate' ? 0.7 : 0 } }) });
      const j = await r.json(); if (r.status !== 200) return json({ error: j.error?.message || `HTTP ${r.status}` }, 502);
      const txt = j.candidates?.[0]?.content?.parts?.map(p => p.text).join('') || '';
      try { return json({ result: JSON.parse(txt) }); } catch { return json({ error: 'A modell válasza nem JSON.' }, 502); }
    } catch (e) { return json({ error: e.name === 'AbortError' ? 'A Gemini nem válaszolt időben (10 mp).' : e.message }, 504); } finally { clearTimeout(t); }
  }
  return json({ error: 'Ismeretlen.' }, 404);
};
export const config = { path: ['/api/gemini-check', '/api/ai-evaluate', '/api/ai-invoice'], method: 'POST' };
