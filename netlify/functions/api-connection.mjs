import { guard, json } from './lib/auth.mjs';
import { profiles } from './lib/config.mjs';
import { connectionTest } from './lib/kkk2.mjs';
export default async (req) => {
  const g = guard(req); if (g) return g;
  const out = [];
  const P = await profiles();
  const users = [...new Set(P.filter(p => p.pw).map(p => p.user))];
  for (const u of users) { try { out.push({ user: u, ...(await connectionTest(u)) }); } catch (e) { out.push({ user: u, id: -1, message: e.message }); } }
  for (const p of P.filter(p => !p.pw)) out.push({ user: p.user, id: -1, message: `Nincs jelszó (KKK2_PASS_${p.user}).` });
  return json({ results: out });
};
export const config = { path: '/api/connection-test', method: 'POST' };
