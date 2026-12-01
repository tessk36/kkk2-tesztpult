// Gemini: kulcsellenőrzés, valamint az AI-feladatok (jegyzőkönyvi értékelés, számla) indítása és lekérdezése.
// A hosszabb gondolkodású modellek miatt a hívás háttérfüggvényben fut (15 perc), a felület lekérdezéssel várja.
import { guard, json, internalToken } from './lib/auth.mjs';
import { env, geminiKey, cleanKey } from './lib/config.mjs';
import { setSecret } from './lib/secrets.mjs';
import { log } from './lib/log.mjs';
import { getJSON, setJSON, rid } from './lib/store.mjs';
import { listModels, modelOrder } from './lib/gemini.mjs';

export default async (req) => {
  const g = guard(req); if (g) return g;
  const url = new URL(req.url); const part = url.pathname.split('/')[2];
  if (part === 'ai-job') {                                   // állapot lekérdezése
    const j = await getJSON('aj/' + (url.searchParams.get('id') || ''));
    if (!j) return json({ error: 'Nincs ilyen AI-feladat.' }, 404);
    const { input, ...rest } = j; return json(rest);
  }
  const b = await req.json().catch(() => ({}));
  const probe = async key => { try { const models = await listModels(key); const have = new Set(models); return { state: 'érvényes', models, order: modelOrder().map(m => ({ model: m, available: have.has(m) })) }; } catch (e) { return { state: e.status === 400 || e.status === 403 ? 'érvénytelen' : 'hiba', detail: e.message }; } };
  if (part === 'gemini-check') {
    // A beírt kulcsot csak ellenőrzi; a szerveren tárolt kulcsot is külön ellenőrzi, hogy kiderüljön, melyik hibás.
    const typed = cleanKey(b.key); const srv = await geminiKey();
    const out = { typed: typed ? await probe(typed) : null, server: srv.key ? { ...(await probe(srv.key)), src: srv.src } : { state: 'nincs kulcs', src: null } };
    const main = out.typed || out.server; return json({ ...main, fromEnv: !typed, ...out });
  }
  if (part === 'gemini-key') {
    // Kulcs mentése a szerverre (titkosítva); csak érvényes kulcs menthető. Üres érték: a felületi kulcs törlése.
    const k = cleanKey(b.key);
    if (!k) { await setSecret('gemini', ''); await log('[BEÁLLÍTÁS] Gemini-kulcs törölve a felületen'); return json({ ok: true, deleted: true }); }
    const pr = await probe(k); if (pr.state !== 'érvényes') return json({ error: 'A kulcs nem érvényes, nem mentettem: ' + (pr.detail || pr.state) }, 400);
    await setSecret('gemini', k); await log('[BEÁLLÍTÁS] Gemini-kulcs mentve a felületen (titkosítva)'); return json({ ok: true, ...pr });
  }
  if (part === 'ai-assist') {
    if (!String(b.message || '').trim()) return json({ error: 'Írd be a kérdést.' }, 400);
    if (JSON.stringify(b).length > 400000) return json({ error: 'Túl nagy kérés (az XML legfeljebb kb. 300 KB lehet).' }, 400);
  }
  if (part === 'ai-evaluate' || part === 'ai-invoice' || part === 'ai-assist') {
    if (!(await geminiKey()).key) return json({ error: 'Nincs Gemini-kulcs: mentsd a Beállításokban, vagy állítsd be a GEMINI_API_KEY változót.' }, 400);
    if (part === 'ai-invoice' && b.data) {
      if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(b.mime || '')) return json({ error: 'Csak JPG, PNG, WebP vagy PDF tölthető fel.' }, 400);
      if (b.data.length > 6e6) return json({ error: 'A fájl túl nagy (legfeljebb kb. 4 MB).' }, 400);
    }
    const id = rid();
    await setJSON('aj/' + id, { id, kind: part, status: 'fut', createdAt: Date.now(), input: b });
    const res = await fetch(`${url.origin}/.netlify/functions/ai-worker-background`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-internal': internalToken() }, body: JSON.stringify({ id }) }).catch(e => ({ status: 0, e }));
    if (res.status !== 202 && res.status !== 200) { await setJSON('aj/' + id, { id, kind: part, status: 'hiba', error: 'A háttérfeladat nem indult el.' }); return json({ error: 'A háttérfeladat nem indult el.' }, 502); }
    return json({ jobId: id, models: modelOrder() }, 202);
  }
  return json({ error: 'Ismeretlen.' }, 404);
};
export const config = { path: ['/api/gemini-check', '/api/ai-evaluate', '/api/ai-invoice', '/api/ai-job', '/api/gemini-key', '/api/ai-assist'], method: ['GET', 'POST'] };
