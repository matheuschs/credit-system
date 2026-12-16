import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../config/database.js';
import { authenticate, requireRole } from '../../middlewares/auth.middleware.js';
import { id, required } from '../../utils/fields.js';
import { idempotent } from '../../utils/idempotency.js';
import { moveStock } from './stock.service.js';

const adjustment = z.object({
  product_id: id,
  quantity_delta: z.coerce.number().int('Use peças inteiras').min(-1000000).max(1000000).refine((v) => v !== 0, 'Informe a quantidade'),
  reason: required(200),
});

export const stockRoutes = Router()
  .use(authenticate, requireRole('ADMIN'))
  .get('/movements', async (req, res) => {
    const { rows } = await pool.query(
      `SELECT m.id, m.type, m.quantity_delta, m.balance_after, m.reason, m.created_at, u.name AS user_name
       FROM stock_movements m JOIN users u ON u.id = m.user_id
       WHERE m.product_id = $1 ORDER BY m.id DESC LIMIT 20`,
      [id.parse(req.query.product_id)],
    );
    res.json(rows);
  })
  .post('/adjustments', idempotent((req, db) => {
    const data = adjustment.parse(req.body);
    return moveStock(db, { productId: data.product_id, delta: data.quantity_delta, reason: data.reason, type: 'ADJUSTMENT', userId: req.user.id });
  }));
