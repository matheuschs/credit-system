import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../config/database.js';
import { env } from '../../config/env.js';
import { authenticate, requireRole } from '../../middlewares/auth.middleware.js';
import { AppError } from '../../utils/AppError.js';
import { insert } from '../../utils/crud.js';
import { id, money, required } from '../../utils/fields.js';
import { idempotent } from '../../utils/idempotency.js';
import { transaction } from '../../utils/transaction.js';
import { location } from '../cash/cash.routes.js';
import { payAccount, reversePayment } from './accounts.service.js';

const PAGE = 10;
const classification = z.enum(['PERSONAL', 'BUSINESS']);
const positive = money.refine((v) => Number(v) > 0, 'O valor deve ser maior que zero');
const account = z.object({
  description: required(190), supplier_id: z.union([id, z.literal('')]).optional(), classification, category_id: id, amount: positive,
  due_date: z.string().date('Data inválida'),
  installments: z.coerce.number().int().min(1).max(360).default(1),
});

export const accountsRoutes = Router()
  .use(authenticate, requireRole('ADMIN'))
  .get('/options', async (req, res) => {
    const categories = await pool.query("SELECT id, name, classification FROM expense_categories WHERE active AND kind = 'ACCOUNT' ORDER BY name");
    const methods = await pool.query('SELECT id, code, name FROM payment_methods WHERE active ORDER BY id');
    const suppliers = await pool.query('SELECT id, name FROM suppliers WHERE active ORDER BY name');
    res.json({ categories: categories.rows, methods: methods.rows, suppliers: suppliers.rows });
  })
  .post('/categories', async (req, res) => {
    const data = z.object({ name: required(60), classification }).parse(req.body);
    res.status(201).json(await insert(pool, 'expense_categories', data));
  })
  .get('/summary', async (req, res) => {
    const tz = env.STORE_TIMEZONE;
    const today = '(now() AT TIME ZONE $1)::date';
    const { rows: [row] } = await pool.query(
      `SELECT coalesce(sum(balance), 0)::numeric(14,2) AS open,
         coalesce(sum(balance) FILTER (WHERE due_date < ${today}), 0)::numeric(14,2) AS overdue,
         (count(*) FILTER (WHERE balance > 0 AND due_date < ${today}))::int AS overdue_count,
         coalesce(sum(balance) FILTER (WHERE due_date BETWEEN ${today} AND ${today} + 30), 0)::numeric(14,2) AS next_30_days,
         (SELECT coalesce(sum(p.amount), 0) FROM account_payments p JOIN accounts_payable a ON a.id = p.account_id
           WHERE p.status = 'VALID' AND a.status = 'ACTIVE'
             AND date_trunc('month', p.paid_at AT TIME ZONE $1) = date_trunc('month', now() AT TIME ZONE $1))::numeric(14,2) AS paid_month
       FROM v_account_balances WHERE status = 'ACTIVE'`, [tz]);
    res.json(row);
  })
  // uma linha por conta; as parcelas de uma mesma conta ficam juntas (mostra a próxima em aberto)
  .get('/', async (req, res) => {
    const f = z.object({
      filter: z.enum(['open', 'paid', 'all']).default('open'), classification: classification.optional(), category_id: id.optional(),
      q: z.string().trim().max(100).optional(), page: z.coerce.number().int().min(1).default(1),
    }).parse(req.query);
    const params = [env.STORE_TIMEZONE];
    const where = ["v.status = 'ACTIVE'"];
    const add = (sql, value) => { params.push(value); where.push(sql.replace('?', `$${params.length}`)); };
    if (f.classification) add('v.classification = ?', f.classification);
    if (f.category_id) add('v.category_id = ?', f.category_id);
    if (f.q) add("regexp_replace(v.description, ' \\(\\d+/\\d+\\)$', '') ILIKE ?", `%${f.q.replace(/[\\%_]/g, '\\$&')}%`);
    const status = f.filter === 'open' ? 'WHERE g.balance_total > 0' : f.filter === 'paid' ? 'WHERE g.balance_total = 0' : '';
    params.push((f.page - 1) * PAGE);
    const { rows } = await pool.query(
      `WITH r AS (
         SELECT v.*, coalesce(v.series_id, v.id) AS key, regexp_replace(v.description, ' \\(\\d+/\\d+\\)$', '') AS base
         FROM v_account_balances v WHERE ${where.join(' AND ')}
       ), g AS (
         SELECT key, count(*)::int AS parts, (count(*) FILTER (WHERE balance = 0))::int AS paid_parts, sum(balance) AS balance_total FROM r GROUP BY key
       ), pick AS (
         SELECT DISTINCT ON (key) * FROM r ORDER BY key, (balance > 0) DESC, CASE WHEN balance > 0 THEN due_date END ASC, due_date DESC
       )
       SELECT p.id, p.key, p.base AS description, s.name AS supplier, p.classification, c.name AS category, p.amount, p.balance,
         to_char(p.due_date, 'YYYY-MM-DD') AS due_date, (p.balance > 0 AND p.due_date < (now() AT TIME ZONE $1)::date) AS is_overdue,
         p.installment_number, g.parts, g.paid_parts, count(*) OVER ()::int AS total_rows
       FROM pick p JOIN g USING (key) JOIN expense_categories c ON c.id = p.category_id LEFT JOIN suppliers s ON s.id = p.supplier_id
       ${status}
       ORDER BY (g.balance_total > 0) DESC, CASE WHEN g.balance_total > 0 THEN p.due_date END ASC, p.due_date DESC, p.id
       LIMIT ${PAGE} OFFSET $${params.length}`, params);
    res.json({ rows, count: rows[0]?.total_rows ?? 0, page_size: PAGE });
  })
  .get('/series/:key', async (req, res) => {
    const { rows } = await pool.query(
      `SELECT id, installment_number AS number, amount, balance, to_char(due_date, 'YYYY-MM-DD') AS due_date,
         (balance > 0 AND due_date < (now() AT TIME ZONE $2)::date) AS is_overdue
       FROM v_account_balances WHERE status = 'ACTIVE' AND coalesce(series_id, id) = $1 ORDER BY installment_number NULLS FIRST, due_date`,
      [id.parse(req.params.key), env.STORE_TIMEZONE]);
    res.json(rows);
  })
  .get('/:id', async (req, res) => {
    const { rows: [row] } = await pool.query(
      `SELECT id, description, amount, balance, to_char(due_date, 'YYYY-MM-DD') AS due_date, installment_number, installment_total, status
       FROM v_account_balances WHERE id = $1`, [id.parse(req.params.id)]);
    if (!row) throw new AppError(404, 'Conta não encontrada');
    res.json(row);
  })
  .post('/', idempotent(async (req, db) => {
    const { installments, description, due_date, ...data } = account.parse(req.body);
    // cada parcela vira uma conta; "amount" é o valor de cada uma
    const { rows } = await db.query(
      `INSERT INTO accounts_payable (description, classification, category_id, amount, due_date, user_id, supplier_id, installment_number, installment_total)
       SELECT $1 || CASE WHEN $6::int > 1 THEN ' (' || n || '/' || $6::int || ')' ELSE '' END, $2, $3, $4,
         ($5::date + make_interval(months => n - 1))::date, $7, $8::bigint,
         CASE WHEN $6::int > 1 THEN n END, CASE WHEN $6::int > 1 THEN $6::smallint END
       FROM generate_series(1, $6::int) n RETURNING id`,
      [description, data.classification, data.category_id, data.amount, due_date, installments, req.user.id, data.supplier_id || null],
    );
    if (rows.length > 1) await db.query('UPDATE accounts_payable SET series_id = $1 WHERE id = ANY($2)', [Math.min(...rows.map((r) => Number(r.id))), rows.map((r) => r.id)]);
    return { created: rows.length };
  }))
  .post('/:id/payments', idempotent((req, db) => {
    const data = z.object({ amount: positive, payment_method_id: id, money_location: location }).parse(req.body);
    return payAccount(db, {
      accountId: id.parse(req.params.id), amount: data.amount, methodId: data.payment_method_id,
      moneyLocation: data.money_location, userId: req.user.id,
    });
  }))
  .get('/:id/payments', async (req, res) => {
    const { rows } = await pool.query('SELECT id, amount, paid_at, status FROM account_payments WHERE account_id = $1 ORDER BY id DESC', [id.parse(req.params.id)]);
    res.json(rows);
  })
  .post('/payments/:id/reverse', idempotent((req, db) =>
    reversePayment(db, { paymentId: id.parse(req.params.id), reason: required(150).parse(req.body.reason), userId: req.user.id })))
  .post('/:id/cancel', async (req, res) => {
    const accountId = id.parse(req.params.id);
    await transaction(async (db) => {
      await db.query('SELECT 1 FROM accounts_payable WHERE id = $1 FOR UPDATE', [accountId]);
      const { rowCount } = await db.query(
        `UPDATE accounts_payable SET status = 'CANCELLED' WHERE id = $1 AND status = 'ACTIVE' AND purchase_id IS NULL
         AND NOT EXISTS (SELECT 1 FROM account_payments WHERE account_id = $1 AND status = 'VALID')`,
        [accountId],
      );
      if (!rowCount) throw new AppError(422, 'Estorne os pagamentos antes. Contas de compra são canceladas pela própria compra');
    });
    res.status(204).end();
  });
