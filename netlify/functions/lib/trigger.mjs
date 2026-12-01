import { internalToken } from './auth.mjs';
import { env } from './config.mjs';
// A háttér-beküldő indítása. Az URL a kérésből vagy a Netlify által adott URL változóból jön.
export async function triggerWorker(origin, runId) {
  const base = origin || env('URL');
  const res = await fetch(`${base}/.netlify/functions/run-worker-background`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-internal': internalToken() }, body: JSON.stringify({ runId }) });
  return res.status;
}
// A terheléses teszt első kötegének indítása háttérben.
export async function triggerLoad(origin, id) {
  const base = origin || env('URL');
  const res = await fetch(`${base}/.netlify/functions/load-step-background`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-internal': internalToken() }, body: JSON.stringify({ id }) });
  return res.status;
}
