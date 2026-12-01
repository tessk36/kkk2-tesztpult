// Ügyfél az openinfnav MCP-szerverhez (NAV vám- és adóinformatikai tudásbázis, token nélkül).
// Streamable HTTP: a válasz JSON vagy SSE lehet; a munkamenet-azonosítót (Mcp-Session-Id) megőrzi.
import { env } from './config.mjs';
export const OPENINF_URL = () => env('OPENINF_MCP_URL', 'https://openinfnav.netlify.app/mcp');
let sess = null, seq = 0;
async function rpc(method, params, { notify = false, ms = 45e3 } = {}) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try {
    const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-06-18' };
    if (sess) headers['mcp-session-id'] = sess;
    const body = notify ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', id: ++seq, method, params };
    const r = await fetch(OPENINF_URL(), { method: 'POST', headers, body: JSON.stringify(body), signal: ctl.signal });
    const sid = r.headers.get('mcp-session-id'); if (sid) sess = sid;
    if (notify) return null;
    const txt = await r.text();
    if (!r.ok) throw new Error(`openinfnav HTTP ${r.status}: ${txt.slice(0, 200)}`);
    let msg = null;
    if ((r.headers.get('content-type') || '').includes('event-stream')) {
      for (const ev of txt.split(/\n\n/)) { const d = ev.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5).trim()).join(''); if (!d) continue; try { const j = JSON.parse(d); if (j.id === body.id) msg = j; } catch {} }
    } else msg = JSON.parse(txt);
    if (!msg) throw new Error('openinfnav: nincs válasz');
    if (msg.error) throw new Error('openinfnav: ' + (msg.error.message || JSON.stringify(msg.error)));
    return msg.result;
  } catch (e) { throw e.name === 'AbortError' ? new Error('openinfnav: időtúllépés') : e; }
  finally { clearTimeout(t); }
}
let ready = null;
async function init() {
  if (!ready) ready = (async () => { sess = null; await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'kkk2-tesztpult', version: '1.0.0' } }); await rpc('notifications/initialized', {}, { notify: true }).catch(() => {}); })();
  try { await ready; } catch (e) { ready = null; throw e; }
}
// Eszközhívás: a szöveges tartalmat adja vissza (JSON-ként értelmezve, ha az).
export async function callOpeninf(name, args) {
  await init();
  let res;
  try { res = await rpc('tools/call', { name, arguments: args || {} }); }
  catch (e) { if (/session|HTTP 4(00|04)/i.test(e.message)) { ready = null; await init(); res = await rpc('tools/call', { name, arguments: args || {} }); } else throw e; }
  const txt = (res?.content || []).filter(c => c.type === 'text').map(c => c.text).join('\n');
  if (res?.structuredContent) return res.structuredContent;
  try { return JSON.parse(txt); } catch { return { szoveg: txt, hiba: !!res?.isError }; }
}
