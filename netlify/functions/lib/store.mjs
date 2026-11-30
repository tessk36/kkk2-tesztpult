import { getStore } from '@netlify/blobs';
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';

// Helyi tesztekhez fájlalapú tár (BLOBS_LOCAL_DIR); Netlify-on a Netlify Blobs.
function fileStore(root) {
  const f = k => join(root, encodeURIComponent(k));
  return {
    async get(k, o = {}) { if (!existsSync(f(k))) return null; const t = readFileSync(f(k), 'utf8'); return o.type === 'json' ? JSON.parse(t) : t; },
    async set(k, v) { mkdirSync(root, { recursive: true }); writeFileSync(f(k), String(v)); },
    async setJSON(k, v) { mkdirSync(root, { recursive: true }); writeFileSync(f(k), JSON.stringify(v)); },
    async list({ prefix = '' } = {}) { if (!existsSync(root)) return { blobs: [] }; return { blobs: readdirSync(root).map(decodeURIComponent).filter(k => k.startsWith(prefix)).map(key => ({ key })) }; },
  };
}
export const store = () => process.env.BLOBS_LOCAL_DIR ? fileStore(process.env.BLOBS_LOCAL_DIR) : getStore({ name: 'tesztpult', consistency: 'strong' });
export async function getJSON(key, def = null) { const v = await store().get(key, { type: 'json' }); return v ?? def; }
export async function setJSON(key, val) { await store().setJSON(key, val); return val; }
export async function list(prefix) { const { blobs } = await store().list({ prefix }); return blobs.map(b => b.key); }
export const rid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
