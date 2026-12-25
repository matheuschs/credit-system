import { env } from '../config/env.js';

// Origens permitidas: a própria página, CORS_ORIGIN (lista separada por vírgula)
// e, atrás de proxy confiável (Vercel/Render), o host original repassado pelo proxy.
export function isAllowedOrigin(req, origin) {
  if (!origin) return true;
  const proto = (env.TRUST_PROXY && req.get('x-forwarded-proto')) || req.protocol;
  const allowed = new Set([`${proto}://${req.get('host')}`]);
  for (const value of String(env.CORS_ORIGIN ?? '').split(',').map((s) => s.trim()).filter(Boolean)) allowed.add(value);
  if (env.TRUST_PROXY) {
    const forwarded = req.get('x-vercel-forwarded-host') || req.get('x-forwarded-host');
    if (forwarded) allowed.add(`${proto}://${forwarded}`);
  }
  return allowed.has(origin);
}
