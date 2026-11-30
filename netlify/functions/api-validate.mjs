import { guard, json } from './lib/auth.mjs';
import { validate } from './lib/xsd.mjs';
export default async (req) => {
  const g = guard(req); if (g) return g;
  const { xml } = await req.json().catch(() => ({}));
  if (!xml || xml.length > 4e6) return json({ error: 'Hiányzó vagy túl nagy XML (max. 4 MB).' }, 400);
  return json(await validate(xml));
};
export const config = { path: '/api/validate', method: 'POST' };
