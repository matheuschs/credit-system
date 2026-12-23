import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../config/database.js';
import { env } from '../../config/env.js';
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
    const f = z.object({
      from: z.string().date().optional(), to: z.string().date().optional(),
      place: location.optional(), direction: z.enum(['IN', 'OUT']).optional(),
      source: z.enum(['MANUAL', 'PAYMENT', 'OPENING', 'EXPENSE', 'ACCOUNT_PAYMENT']).optional(),
      q: z.string().trim().max(100).optional(),
      page: z.coerce.number().int().min(1).max(100000).default(1),
    }).parse(req.query);
    const balances = await pool.query(
      `SELECT l.money_location, coalesce(sum(CASE c.direction WHEN 'IN' THEN c.amount ELSE -c.amount END), 0)::numeric(14,2) AS balance,
         coalesce(bool_or(c.source_type = 'OPENING'), false) AS opened
       FROM (VALUES ('DRAWER'), ('BANK')) l(money_location)
       LEFT JOIN cash_transactions c USING (money_location) GROUP BY l.money_location ORDER BY 1 DESC`,
    );
    const params = [];
    const where = [];
    const add = (sql, value) => { params.push(value); where.push(sql.replace('?', `$${params.length}`)); };
    if (f.from || f.to) {
      const tz = `$${params.length + 1}`;
      params.push(env.STORE_TIMEZONE);
      if (f.from) add(`(c.occurred_at AT TIME ZONE ${tz})::date >= ?`, f.from);
      if (f.to) add(`(c.occurred_at AT TIME ZONE ${tz})::date <= ?`, f.to);
    }
    if (f.place) add('c.money_location = ?', f.place);
    if (f.direction) add('c.direction = ?', f.direction);
    if (f.source) add('c.source_type = ?', f.source);
    if (f.q) add('c.description ILIKE ?', `%${f.q.replace(/[\\%_]/g, '\\$&')}%`);
    const PAGE = 10;
    params.push((f.page - 1) * PAGE);
    const history = await pool.query(
      `SELECT c.*, EXISTS (SELECT 1 FROM cash_transactions r WHERE r.reversal_of_id = c.id) AS reversed,
         count(*) OVER ()::int AS total_rows
       FROM cash_transactions c ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY c.id DESC LIMIT ${PAGE} OFFSET $${params.length}`, params);
    const count = history.rows[0]?.total_rows ?? 0;
    res.json({
      balances: balances.rows,
      history: history.rows.map((r) => { delete r.total_rows; return r; }),
      count, page_size: PAGE,
    });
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
      "SELECT * FROM cash_transactions WHERE id = $1 AND source_type = 'MANUAL' AND reversal_of_id IS NULL FOR UPDATE",
      [id.parse(req.params.id)],
    );
    if (!original) throw new AppError(422, 'Somente lançamentos manuais podem ser estornados aqui');
    const { rowCount: reversed } = await db.query('SELECT 1 FROM cash_transactions WHERE reversal_of_id = $1', [original.id]);
    if (reversed) throw new AppError(422, 'Este lançamento já foi estornado');
    return insert(db, 'cash_transactions', {
      direction: original.direction === 'IN' ? 'OUT' : 'IN', amount: original.amount, money_location: original.money_location,
      payment_method_id: original.payment_method_id, source_type: 'MANUAL', reversal_of_id: original.id,
      description: `Estorno: ${reason}`, user_id: req.user.id,
    });
  }));
