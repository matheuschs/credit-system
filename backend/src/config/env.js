import 'dotenv/config';
import { z } from 'zod';

export const env = z.object({
  DATABASE_URL: z.string().min(1),
  // conexão direta (sem pooler), usada nas migrations; se faltar, vale DATABASE_URL
  DATABASE_URL_UNPOOLED: z.string().min(1).optional(),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(50).default(5),
  JWT_SECRET: z.string().min(32, 'use ao menos 32 caracteres'),
  STORE_TIMEZONE: z.string().default('America/Sao_Paulo'),
  COOKIE_SECURE: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  PORT: z.coerce.number().default(3001),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
}).parse(process.env);
