// Ütemezett regressziós futás és terheléses teszt beállítása.
import { guard, json } from './lib/auth.mjs';
import { getJSON, setJSON, list, store, rid } from './lib/store.mjs';
import { makeTemplate } from './lib/template.mjs';
import { log } from './lib/log.mjs';
import { validate } from './lib/xsd.mjs';
import { triggerLoad } from './lib/trigger.mjs';
const LOAD_MAX = 500000, LOAD_TPL_MAX = 20;
const pub = j => ({ ...j, tpl: undefined, tpls: (j.tpls || [{ caseId: j.caseId, name: j.caseId, weight: 1, sent: j.sent }]).map(t => ({ ...t, tpl: undefined })) });
export default async (req) => {
  const g = guard(req); if (g) return g;
  const url = new URL(req.url); const kind = url.pathname.split('/')[2]; const id = url.pathname.split('/')[3];
  if (kind === 'schedule') {
    if (req.method === 'GET') return json(await getJSON('schedule', { enabled: false }));
    const b = await req.json().catch(() => ({}));
    const days = (b.days || []).map(Number).filter(d => d >= 0 && d <= 6);
    if (b.enabled && (!days.length || !/^\d{2}:\d{2}$/.test(b.time || '') || ![10, 100].includes(+b.n) || !Array.isArray(b.cases) || !b.cases.length)) return json({ error: 'Nap(ok), időpont (óó:pp), 10 vagy 100 eset és a tesztesetek XML-je kell.' }, 400);
    const sch = { enabled: !!b.enabled, days, time: b.time, n: +b.n || 100, cases: (b.cases || []).map(c => ({ caseId: c.caseId, tpl: makeTemplate(c.xml), allowInvalid: !!c.allowInvalid, asUser: c.asUser || null })), lastRunDay: null, updatedAt: Date.now() };
    await setJSON('schedule', sch); await log(`Ütemezés mentve  ${sch.enabled ? sch.days.join(',') + ' ' + sch.time + ' ' + sch.n + ' eset' : 'kikapcsolva'}`);
    return json({ ...sch, cases: sch.cases.length });
  }
  if (kind === 'load') {
    if (req.method === 'GET') { const ks = await list('load/'); const out = []; for (const k of ks) { const j = await getJSON(k); if (j) out.push(pub(j)); } return json({ jobs: out.sort((a, b) => b.createdAt - a.createdAt) }); }
    if (req.method === 'DELETE' && id) { const j = await getJSON(`load/${id}`); if (!j) return json({ error: 'Nincs ilyen feladat.' }, 404); j.status = 'leállítva'; await setJSON(`load/${id}`, j); await log(`Terheléses teszt leállítva  ${id}`); return json({ ok: true }); }
    const b = await req.json().catch(() => ({}));
    const n = +b.n, every = +b.every, batch = +b.batch, brake = b.brake == null ? 100 : +b.brake;
    // Sablonok: több teszteset / XML, arányokkal. Régi forma (egy xml) is megy.
    const items = Array.isArray(b.items) ? b.items : (b.xml ? [{ caseId: b.caseId, xml: b.xml, weight: 1 }] : []);
    if (!items.length || items.length > LOAD_TPL_MAX) return json({ error: `1–${LOAD_TPL_MAX} sablon (teszteset vagy XML) kell.` }, 400);
    if (!(n >= 1 && n <= LOAD_MAX) || !(every >= 1 && every <= 1440) || !(batch >= 1 && batch <= 1000) || !(brake >= 1 && brake <= 100)) return json({ error: `Darabszám 1–${LOAD_MAX}, gyakoriság 1–1440 perc, kötegméret 1–1000, vészfék 1–100% kell.` }, 400);
    const tpls = []; const bad = [];
    for (const [i, it] of items.entries()) {
      const xml = String(it.xml || ''); const name = String(it.name || it.caseId || `sablon ${i + 1}`).slice(0, 120);
      const w = Math.round(+it.weight || 1); const c = it.count == null ? null : Math.round(+it.count);
      if (c != null && !(c >= 0 && c <= LOAD_MAX)) { bad.push(`${name}: a darabszám 0–${LOAD_MAX} lehet`); continue; }
      if (!xml || xml.length > 2e6) { bad.push(`${name}: hiányzó vagy 2 MB-nál nagyobb XML`); continue; }
      if (!(w >= 1 && w <= 100)) { bad.push(`${name}: az arány 1–100 lehet`); continue; }
      const v = await validate(xml);
      if (!v.valid) { bad.push(`${name}: XSD-hiba – ${(v.errors || []).slice(0, 2).map(e => e.message).join(' | ')}`); continue; }
      tpls.push({ caseId: String(it.caseId || 'TERHELES').slice(0, 40), name, msg: v.message, weight: w, ...(c != null ? { count: c } : {}), tpl: makeTemplate(xml), sent: 0 });
    }
    if (bad.length) return json({ error: 'Nem induló sablon: ' + bad.join('; '), errors: bad }, 400);
    if (tpls.every(t => t.count != null) && tpls.reduce((a, t) => a + t.count, 0) !== n) return json({ error: 'A sablonok darabszámának összege nem egyezik a Darabszámmal.' }, 400);
    const job = { id: rid(), caseId: tpls.map(t => t.caseId).join('+').slice(0, 80), tpls, total: n, batch, every: Math.max(5, Math.ceil(every / 5) * 5), brake, sent: 0, runs: [], status: 'fut', nextAt: Date.now(), createdAt: Date.now() };
    await setJSON(`load/${job.id}`, job); await log(`Terheléses teszt indítva  ${job.id}  ${n} db, ${batch}/köteg, ${every} percenként, sablonok: ${tpls.map(t => `${t.name}×${t.count ?? t.weight}`).join(', ')}`);
    await triggerLoad(new URL(req.url).origin, job.id).catch(e => log(`Terheléses teszt első köteg indítási hiba  ${job.id}  ${e.message}`));   // az első köteg azonnal, háttérben
    return json(pub(job), 201);
  }
  return json({ error: 'Ismeretlen.' }, 404);
};
export const config = { path: ['/api/schedule', '/api/load', '/api/load/:id'] };
