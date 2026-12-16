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
    const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mês inválido').parse(req.query.month);
    const where = "date_trunc('month', e.paid_at AT TIME ZONE $1) = $2::date";
    const values = [env.STORE_TIMEZONE, `${month}-01`];
    const rows = await pool.query(
      `SELECT e.id, e.description, e.classification, c.name AS category, e.amount, e.paid_at, e.status
       FROM expenses e JOIN expense_categories c ON c.id = e.category_id WHERE ${where} ORDER BY e.id DESC`, values);
    // o total considera o mês inteiro e ignora os estornados
    const totals = await pool.query(
      `SELECT e.classification, sum(e.amount)::numeric(14,2) AS total FROM expenses e WHERE ${where} AND e.status = 'VALID' GROUP BY 1`, values);
    res.json({ rows: rows.rows, totals: totals.rows });
  })
  .post('/', idempotent(create))
  .post('/:id/reverse', idempotent(reverse));
