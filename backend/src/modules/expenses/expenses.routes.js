import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../config/database.js';
import { env } from '../../config/env.js';
import { authenticate, requireRole } from '../../middlewares/auth.middleware.js';
import { AppError } from '../../utils/AppError.js';
import { insert } from '../../utils/crud.js';
import { id, money, required } from '../../utils/fields.js';
import { idempotent } from '../../utils/idempotency.js';
import { location } from '../cash/cash.routes.js';

const PAGE = 10;
const classification = z.enum(['PERSONAL', 'BUSINESS']);
const expense = z.object({
  description: required(190), classification, category_id: id, payment_method_id: id, money_location: location,
  amount: money.refine((v) => Number(v) > 0, 'O valor deve ser maior que zero'),
});

async function create(req, db) {
  const { money_location, ...data } = expense.parse(req.body);
  const category = await db.query("SELECT 1 FROM expense_categories WHERE id = $1 AND kind = 'EXPENSE' AND active", [data.category_id]);
  if (!category.rowCount) throw new AppError(422, 'Categoria de gasto inválida');
  // compra no cartão de crédito só afeta o caixa quando a fatura (uma conta) é paga
  const method = await db.query("SELECT 1 FROM payment_methods WHERE id = $1 AND active AND code <> 'CREDIT_CARD'", [data.payment_method_id]);
  if (!method.rowCount) throw new AppError(422, 'Gasto no cartão de crédito entra pela fatura, na tela Contas');
  const row = await insert(db, 'expenses', { ...data, user_id: req.user.id });
  await insert(db, 'cash_transactions', {
    direction: 'OUT', amount: row.amount, money_location, payment_method_id: row.payment_method_id,
    source_type: 'EXPENSE', expense_id: row.id, description: row.description, user_id: req.user.id,
  });
  return row;
}

async function reverse(req, db) {
  const reason = required(150).parse(req.body.reason);
  const expenseId = id.parse(req.params.id);
  const { rowCount } = await db.query(
    "UPDATE expenses SET status = 'REVERSED', reversed_at = now(), reversed_by = $2, reversal_reason = $3 WHERE id = $1 AND status = 'VALID'",
    [expenseId, req.user.id, reason]);
  if (!rowCount) throw new AppError(422, 'Gasto não encontrado ou já estornado');
  await db.query(
    `INSERT INTO cash_transactions (direction, amount, money_location, payment_method_id, source_type, expense_id, reversal_of_id, description, user_id)
     SELECT 'IN', amount, money_location, payment_method_id, source_type, expense_id, id, $2, $3
     FROM cash_transactions WHERE expense_id = $1 AND reversal_of_id IS NULL`,
    [expenseId, `Estorno: ${reason}`, req.user.id]);
  return { id: expenseId, status: 'REVERSED' };
}

export const expensesRoutes = Router()
  .use(authenticate, requireRole('ADMIN'))
  .get('/options', async (req, res) => {
    const categories = await pool.query("SELECT id, name, classification FROM expense_categories WHERE kind = 'EXPENSE' AND active ORDER BY name");
    const methods = await pool.query('SELECT id, code, name FROM payment_methods WHERE active ORDER BY id');
    res.json({ categories: categories.rows, methods: methods.rows });
  })
  .post('/categories', async (req, res) => {
    const data = z.object({ name: required(60), classification }).parse(req.body);
    res.status(201).json(await insert(pool, 'expense_categories', { ...data, kind: 'EXPENSE' }));
  })
  .get('/', async (req, res) => {
    const f = z.object({
      from: z.string().date('Data inicial inválida'), to: z.string().date('Data final inválida'),
      classification: classification.optional(), category_id: id.optional(), q: z.string().trim().max(100).optional(),
      page: z.coerce.number().int().min(1).default(1),
    }).refine((v) => v.from <= v.to, 'A data inicial é posterior à final').parse(req.query);
    const where = (params, from, to) => {
      params.push(env.STORE_TIMEZONE, from, to);
      const w = ['(e.paid_at AT TIME ZONE $1)::date BETWEEN $2::date AND $3::date'];
      const add = (sql, value) => { params.push(value); w.push(sql.replace('?', `$${params.length}`)); };
      if (f.classification) add('e.classification = ?', f.classification);
      if (f.category_id) add('e.category_id = ?', f.category_id);
      if (f.q) add("e.description ILIKE ?", `%${f.q.replace(/[\\%_]/g, '\\$&')}%`);
      return w.join(' AND ');
    };
    const day = (s) => Date.parse(`${s}T00:00:00Z`);
    const length = (day(f.to) - day(f.from)) / 86400000 + 1;
    const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
    const months = (Number(f.to.slice(0, 4)) * 12 + Number(f.to.slice(5, 7))) - (Number(f.from.slice(0, 4)) * 12 + Number(f.from.slice(5, 7))) + 1;

    const params = [];
    const w = where(params, f.from, f.to);
    const list = await pool.query(
      `SELECT e.id, e.description, e.classification, c.name AS category, e.amount, e.paid_at, e.status, count(*) OVER ()::int AS total_rows
       FROM expenses e JOIN expense_categories c ON c.id = e.category_id WHERE ${w}
       ORDER BY e.paid_at DESC, e.id DESC LIMIT ${PAGE} OFFSET ${(f.page - 1) * PAGE}`, params);
    const sum = await pool.query(`SELECT coalesce(sum(e.amount), 0)::numeric(14,2) AS total, count(*)::int AS n FROM expenses e WHERE ${w} AND e.status = 'VALID'`, params);
    const top = await pool.query(
      `SELECT e.amount, e.description, c.name AS category FROM expenses e JOIN expense_categories c ON c.id = e.category_id
       WHERE ${w} AND e.status = 'VALID' ORDER BY e.amount DESC LIMIT 1`, params);
    const before = [];
    const prev = await pool.query(
      `SELECT coalesce(sum(e.amount), 0)::numeric(14,2) AS total FROM expenses e WHERE ${where(before, iso(day(f.from) - length * 86400000), iso(day(f.from) - 86400000))} AND e.status = 'VALID'`, before);
    const total = Number(sum.rows[0].total);
    res.json({
      rows: list.rows, count: list.rows[0]?.total_rows ?? 0, page_size: PAGE,
      summary: { total: sum.rows[0].total, count: sum.rows[0].n, average_month: (total / months).toFixed(2), biggest: top.rows[0] ?? null, previous_total: prev.rows[0].total },
    });
  })
  .post('/', idempotent(create))
  .post('/:id/reverse', idempotent(reverse));
