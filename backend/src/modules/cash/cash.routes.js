import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../config/database.js';
import { authenticate, requireRole } from '../../middlewares/auth.middleware.js';
import { AppError } from '../../utils/AppError.js';
import { insert } from '../../utils/crud.js';
import { id, money, required } from '../../utils/fields.js';
import { idempotent } from '../../utils/idempotency.js';

export const location = z.enum(['DRAWER', 'BANK']);
const positive = money.refine((v) => Number(v) > 0, 'O valor deve ser maior que zero');
const opening = z.object({ money_location: location, amount: positive });
const manual = opening.extend({ direction: z.enum(['IN', 'OUT']), payment_method_id: id, description: required(200) });

export const cashRoutes = Router()
  .use(authenticate, requireRole('ADMIN'))
  .get('/', async (req, res) => {
    const balances = await pool.query(
      `SELECT l.money_location, coalesce(sum(CASE c.direction WHEN 'IN' THEN c.amount ELSE -c.amount END), 0)::numeric(14,2) AS balance,
         coalesce(bool_or(c.source_type = 'OPENING'), false) AS opened
       FROM (VALUES ('DRAWER'), ('BANK')) l(money_location)
       LEFT JOIN cash_transactions c USING (money_location) GROUP BY l.money_location ORDER BY 1 DESC`,
    );
    const history = await pool.query(
      `SELECT c.*, EXISTS (SELECT 1 FROM cash_transactions r WHERE r.reversal_of_id = c.id) AS reversed
       FROM cash_transactions c ORDER BY c.id DESC LIMIT 50`,
    );
    res.json({ balances: balances.rows, history: history.rows });
  })
  .post('/opening', idempotent((req, db) => insert(db, 'cash_transactions', {
    ...opening.parse(req.body), direction: 'IN', source_type: 'OPENING', description: 'Saldo inicial', user_id: req.user.id,
  })))
  .post('/manual', idempotent((req, db) => insert(db, 'cash_transactions', {
    ...manual.parse(req.body), source_type: 'MANUAL', user_id: req.user.id,
  })))
  .post('/:id/reverse', idempotent(async (req, db) => {
    const reason = required(150).parse(req.body.reason);
    const { rows: [original] } = await db.query(
      "SELECT * FROM cash_transactions WHERE id = $1 AND source_type = 'MANUAL' AND reversal_of_id IS NULL",
      [id.parse(req.params.id)],
    );
    if (!original) throw new AppError(422, 'Somente lançamentos manuais podem ser estornados aqui');
    return insert(db, 'cash_transactions', {
      direction: original.direction === 'IN' ? 'OUT' : 'IN', amount: original.amount, money_location: original.money_location,
      payment_method_id: original.payment_method_id, source_type: 'MANUAL', reversal_of_id: original.id,
      description: `Estorno: ${reason}`, user_id: req.user.id,
    });
  }));
