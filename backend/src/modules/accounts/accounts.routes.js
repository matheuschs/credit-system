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
  .get('/', async (req, res) => {
    const paid = req.query.filter === 'paid';
    const { rows } = await pool.query(
      `SELECT id, description, (SELECT s.name FROM accounts_payable a JOIN suppliers s ON s.id = a.supplier_id WHERE a.id = v_account_balances.id) AS supplier, classification, amount, paid_amount, balance, to_char(due_date, 'YYYY-MM-DD') AS due_date,
         (balance > 0 AND due_date < (now() AT TIME ZONE $1)::date) AS is_overdue
       FROM v_account_balances WHERE status = 'ACTIVE' AND (balance = 0) = $2
       ORDER BY v_account_balances.due_date ${paid ? 'DESC' : 'ASC'}, id LIMIT 200`,
      [env.STORE_TIMEZONE, paid],
    );
    res.json(rows);
  })
  .post('/', idempotent(async (req, db) => {
    const { installments, description, due_date, ...data } = account.parse(req.body);
    // cada parcela vira uma conta; "amount" é o valor de cada uma
    const { rows } = await db.query(
      `INSERT INTO accounts_payable (description, classification, category_id, amount, due_date, user_id, supplier_id)
       SELECT $1 || CASE WHEN $6 > 1 THEN ' (' || n || '/' || $6 || ')' ELSE '' END, $2, $3, $4,
         ($5::date + make_interval(months => n - 1))::date, $7, $8::bigint
       FROM generate_series(1, $6::int) n RETURNING id`,
      [description, data.classification, data.category_id, data.amount, due_date, installments, req.user.id, data.supplier_id || null],
    );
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
