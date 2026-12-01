// Profilok és KKK2-jelszavak kezelése a felületen, valamint az élő ügyfél-nyilvántartás.
import { guard, json } from './lib/auth.mjs';
import { CHANNELS, profiles } from './lib/config.mjs';
import { getJSON, setJSON, list } from './lib/store.mjs';
import { setStoredPassword } from './lib/secrets.mjs';
import { allClients, seed, recordResponse } from './lib/clients.mjs';
import { log } from './lib/log.mjs';

export default async (req) => {
  const g = guard(req); if (g) return g;
  const url = new URL(req.url); const [, , part, sub] = url.pathname.split('/');
  try {
    if (part === 'profiles' && sub === 'password' && req.method === 'POST') {
      const b = await req.json().catch(() => ({})); const user = String(b.user || '').trim();
      if (!/^\d{1,12}$/.test(user)) return json({ error: 'A felhasználó csak számjegy lehet.' }, 400);
      if (b.password && String(b.password).length > 200) return json({ error: 'Túl hosszú jelszó.' }, 400);
      await setStoredPassword(user, b.password ? String(b.password) : '');
      await log(`[BEÁLLÍTÁS] KKK2-jelszó ${b.password ? 'beállítva' : 'törölve'} a felületen  user:${user}`);
      return json({ ok: true, profiles: await profiles() });
    }
    if (part === 'profiles') {
      if (req.method === 'GET') return json({ profiles: await profiles() });
      const b = await req.json().catch(() => ({})); const arr = Array.isArray(b.profiles) ? b.profiles : null;
      if (!arr || arr.length > 50) return json({ error: '1–50 profil adható meg.' }, 400);
      const clean = [];
      for (const p of arr) {
        const ch = String(p.ch || ''), user = String(p.user || '').trim(), eori = String(p.eori || '').trim().toUpperCase(), msg = String(p.msg || '').slice(0, 80);
        if (!CHANNELS[ch]) return json({ error: `Ismeretlen csatorna: ${ch}` }, 400);
        if (!/^\d{1,12}$/.test(user)) return json({ error: `Hibás felhasználó: ${user}` }, 400);
        if (!/^[A-Z]{2}[0-9A-Z]{1,15}$/.test(eori)) return json({ error: `Hibás EORI: ${eori}` }, 400);
        clean.push({ ch, msg, user, eori });
      }
      await setJSON('cfg/profiles', clean); await log(`[BEÁLLÍTÁS] Profilok mentve a felületen  ${clean.length} db`);
      return json({ ok: true, profiles: await profiles() });
    }
    if (part === 'clients') {
      if (sub === 'backfill' && req.method === 'POST') {
        // Kezdő ismeretek + a már letöltött elutasításokban szereplő hibás EORI-k felvétele
        const n = await seed(); let bad = 0;
        for (const k of await list('msgday/')) for (const m of (await getJSON(k)) || []) if ((m.errors || []).length) bad += (await recordResponse({ ...m, downloadedAt: m.at })).length;
        return json({ seeded: n, invalidFound: bad, clients: await allClients() });
      }
      return json({ clients: await allClients() });
    }
  } catch (e) { return json({ error: e.message }, 500); }
  return json({ error: 'Ismeretlen.' }, 404);
};
export const config = { path: ['/api/profiles', '/api/profiles/password', '/api/clients', '/api/clients/backfill'], method: ['GET', 'POST'] };
