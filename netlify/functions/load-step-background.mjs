// Terheléses teszt: az első köteg azonnali indítása háttérben (a köteg XML-jeinek mentése tovább tarthat 10 mp-nél).
import { isInternal } from './lib/auth.mjs';
import { stepJob } from './lib/load.mjs';
import { log } from './lib/log.mjs';
export default async (req) => {
  if (!isInternal(req)) return new Response('Tiltott', { status: 403 });
  const { id } = await req.json().catch(() => ({}));
  if (!/^[\w-]+$/.test(id || '')) return;
  await stepJob(`load/${id}`).catch(e => log(`Terheléses teszt első köteg hiba  ${id}  ${e.message}`));
};
