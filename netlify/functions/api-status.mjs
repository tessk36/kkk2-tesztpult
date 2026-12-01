import { modelOrder } from './lib/gemini.mjs';
import { guard, json } from './lib/auth.mjs';
import { geminiKey, profiles, endpoint, env, TEST_ENDPOINT } from './lib/config.mjs';
export default async (req) => {
  const g = guard(req); if (g) return g;
  let ep, lock = true; try { ep = endpoint(); } catch (e) { ep = e.message; lock = false; }
  return json({ live: true, version: '0.1.0', endpoint: ep, testLock: lock && ep === TEST_ENDPOINT, profiles: await profiles(), gemini: { keySet: !!(await geminiKey()).key, keySrc: (await geminiKey()).src, order: modelOrder() }, autoReply: env('AUTO_REPLY', 'manual'), mcp: (env('MCP_TOKEN') || '').length >= 32 });
};
export const config = { path: '/api/status' };
