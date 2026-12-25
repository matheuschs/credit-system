import cors from 'cors';
import { env } from './env.js';

const allowed = new Set(String(env.CORS_ORIGIN ?? '').split(',').map((s) => s.trim()).filter(Boolean));

export const corsMiddleware = cors({
  origin: (origin, cb) => cb(null, !origin || allowed.has(origin)),
  credentials: true,
});
