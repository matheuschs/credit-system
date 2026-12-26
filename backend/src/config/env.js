import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

// Na Vercel as variáveis vêm da plataforma; arquivos .env só são usados localmente.
// `vercel env pull` gera .env.local na raiz: carregamos ele primeiro para ter
// prioridade sobre backend/.env (o dotenv não sobrescreve variáveis já definidas).
if (!process.env.VERCEL) {
  dotenv.config({ path: fileURLToPath(new URL('../../../.env.local', import.meta.url)) });
  dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)) });
}

export const env = z.object({
  DATABASE_URL: z.string().min(1),
  // conexão direta (sem pooler), usada nas migrations; se faltar, vale DATABASE_URL
  DATABASE_URL_UNPOOLED: z.string().min(1).optional(),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(50).default(5),
  JWT_SECRET: z.string().min(32, 'use ao menos 32 caracteres'),
  STORE_TIMEZONE: z.string().default('America/Sao_Paulo'),
  COOKIE_SECURE: z.enum(['true', 'false'])
    .default(process.env.NODE_ENV === 'production' ? 'true' : 'false')
    .transform((v) => v === 'true'),
  // use 'none' apenas se o navegador chamar a API em outro domínio (com proxy, mantém 'strict')
  COOKIE_SAMESITE: z.enum(['strict', 'lax', 'none']).default('strict'),
  // só confia em X-Forwarded-For quando há proxy conhecido (Render ou opt-in explícito)
  TRUST_PROXY: z.enum(['true', 'false'])
    .default(process.env.RENDER === 'true' ? 'true' : 'false')
    .transform((v) => v === 'true'),
  PORT: z.coerce.number().default(3001),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  // importação de ficha por foto (OCR local com Tesseract.js)
  OCR_LANG: z.string().default('por'),
  OCR_CONF_MIN: z.coerce.number().int().min(0).max(100).default(75),
}).parse(process.env);
