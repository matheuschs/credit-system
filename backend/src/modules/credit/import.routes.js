import { Router, json } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { authenticate, requireRole } from '../../middlewares/auth.middleware.js';
import { AppError } from '../../utils/AppError.js';
import { idempotent } from '../../utils/idempotency.js';
import { env } from '../../config/env.js';
import { pool } from '../../config/database.js';
import * as ocr from './ocr.js';
import { importFicha, normalize } from './import.service.js';

const MAX_IMAGE = 4 * 1024 * 1024;
const imageSchema = z.object({
  data: z.string().min(100, 'Imagem vazia ou inválida'),
  mime: z.enum(['image/jpeg', 'image/png', 'image/webp']),
});
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, message: { error: 'Muitas importações. Aguarde 15 minutos' } });
const payload = z.object({
  customer: z.object({
    full_name: z.string().max(150).optional(), cpf: z.string().max(20).optional(), phone: z.string().max(20).optional(),
    street: z.string().max(120).optional(), street_number: z.string().max(20).optional(),
    district: z.string().max(120).optional(), city: z.string().max(120).optional(),
  }).optional(),
  sheet: z.object({
    description: z.string().max(200).optional(), total: z.string().max(30).optional(),
    installments: z.union([z.number(), z.string()]).optional(), parcel_amount: z.string().optional(),
    sold_on: z.string().optional(), first_due_date: z.string().optional(),
  }).optional(),
  payments: z.array(z.object({
    date: z.string().max(20).optional(), day_month: z.string().max(20).optional(),
    amount: z.string().max(30).optional(), balance: z.string().max(30).optional(),
  })).max(120).optional(),
  due_markers: z.array(z.string().max(20)).max(60).optional(),
  needs_review: z.array(z.string().max(200)).max(30).optional(),
  ocr_text: z.string().max(20000).optional(),
});

export function createImportRouter(extract = ocr.extractFicha) {
  const router = Router();
  router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  router.use(authenticate, requireRole('ADMIN'), limiter);

  // analisa a foto e devolve os dados normalizados para revisão (não grava nada)
  router.post('/analyze', json({ limit: '6mb' }), async (req, res, next) => {
    try {
      const body = imageSchema.parse(req.body);
      const buffer = Buffer.from(body.data, 'base64');
      if (buffer.length > MAX_IMAGE) throw new AppError(413, 'Imagem muito grande (máximo 4 MB)');
      const raw = await extract(buffer, body.mime);
      const { rows: [clock] } = await pool.query("SELECT to_char(now() AT TIME ZONE $1, 'YYYY-MM-DD') AS today", [env.STORE_TIMEZONE]);
      res.json(normalize(raw, clock.today));
    } catch (e) { next(e); }
  });

  // grava a ficha revisada em uma transação; chave de idempotência evita duplo clique
  router.post('/', json({ limit: '100kb' }), idempotent((req, db) => importFicha(db, payload.parse(req.body), req.user)));
  return router;
}
