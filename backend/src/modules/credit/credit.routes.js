import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../config/database.js';
import { env } from '../../config/env.js';
import { authenticate, requireRole } from '../../middlewares/auth.middleware.js';
import { id, money, required } from '../../utils/fields.js';
import { maskCpf } from '../../utils/pii.js';
import { transaction } from '../../utils/transaction.js';
import { idempotent } from '../../utils/idempotency.js';
import * as service from './credit.service.js';

const positive = money.refine((v) => Number(v) > 0, 'O valor deve ser maior que zero');
const plan = { installments: z.coerce.number().int().min(1).max(60), first_due_date: z.string().date('Informe o primeiro vencimento') };
const sheet = z.object({
  description: required(200), sold_on: z.string().date('Data da venda inválida'), total: positive, ...plan,
  down: z.object({ amount: positive, payment_method_id: id, paid_on: z.string().date().optional() }).optional(),
});
const receipt = z.object({
  payment_method_id: id,
  amount: money.refine((v) => Number(v) > 0, 'O valor deve ser maior que zero'),
  sale_id: id.optional(),
  paid_on: z.string().date('Data inválida').optional(),
  installment_ids: z.array(id).max(500).optional(),
  adjustments: z.array(z.object({ installment_id: id, interest: money.optional(), fine: money.optional(), discount: money.optional() })).max(500).optional(),
});

export const creditRoutes = Router()
  .use(authenticate)
  .get('/customers', async (req, res) => {
    const { rows } = await pool.query(
      `SELECT c.id, c.full_name, c.cpf, sum(v.balance)::numeric(12,2) AS debt,
         coalesce(sum(v.balance) FILTER (WHERE v.due_date < (now() AT TIME ZONE $1)::date), 0)::numeric(12,2) AS overdue
       FROM v_installment_balances v JOIN customers c ON c.id = v.customer_id
       WHERE v.status = 'ACTIVE' AND v.balance > 0 GROUP BY c.id ORDER BY overdue DESC, c.full_name`, [env.STORE_TIMEZONE]);
    const scores = await service.scoresOf(pool, rows.map((r) => r.id));
    res.json(rows.map((r) => ({
      ...r, cpf: req.user.role === 'ADMIN' ? r.cpf : maskCpf(r.cpf),
      score: scores.get(r.id) ?? { score: null },
    })));
  })
  .get('/customers/:id', async (req, res) => {
    const customer = id.parse(req.params.id);
    const installments = await pool.query(
      `SELECT id, sale_id, number, amount, balance, to_char(due_date, 'YYYY-MM-DD') AS due_date,
         (due_date < (now() AT TIME ZONE $2)::date) AS is_overdue
       FROM v_installment_balances WHERE customer_id = $1 AND status = 'ACTIVE' AND balance > 0
       ORDER BY v_installment_balances.due_date, id`, [customer, env.STORE_TIMEZONE]);
    const payments = await pool.query(
      `SELECT id, amount, status, coalesce(paid_at, reversed_at) AS paid_at FROM payments
       WHERE customer_id = $1 AND kind = 'INSTALLMENT' ORDER BY id DESC LIMIT 30`, [customer]);
    const { rows: [info] } = await pool.query('SELECT id, full_name, cpf, phone, street, street_number, district, city FROM customers WHERE id = $1', [customer]);
    const sheets = await service.sheetsOf(pool, customer);
    if (info && req.user.role !== 'ADMIN') {
      info.cpf = maskCpf(info.cpf);
      for (const field of ['phone', 'street', 'street_number', 'district', 'city']) delete info[field];
    }
    res.json({ installments: installments.rows, payments: payments.rows, customer: info, sheets, score: (await service.scoresOf(pool, [customer])).get(customer) ?? { score: null, items: [] } });
  })
  .post('/customers/:id/payments', idempotent((req, db) => service.receiveInstallments(db, id.parse(req.params.id), receipt.parse(req.body), req.user)))
  .post('/customers/:id/sheets', requireRole('ADMIN'), idempotent((req, db) => service.createSheet(db, id.parse(req.params.id), sheet.parse(req.body), req.user)))
  .patch('/sheets/:id', requireRole('ADMIN'), async (req, res) => {
    const data = z.object({ description: required(200).optional(), sold_on: z.string().date().optional() }).parse(req.body);
    res.json(await service.updateSheet(pool, id.parse(req.params.id), data));
  })
  .post('/sheets/:id/plan', requireRole('ADMIN'), idempotent((req, db) =>
    service.redoPlan(db, id.parse(req.params.id), z.object({ ...plan, total: positive.optional() }).parse(req.body))))
  .post('/lines/:id/edit', requireRole('ADMIN'), idempotent((req, db) =>
    service.editLine(db, id.parse(req.params.id), z.object({ amount: positive, date: z.string().date('Data inválida') }).parse(req.body), req.user)))
  .patch('/installments/:id/due', requireRole('ADMIN'), async (req, res) => {
    const data = z.object({ due_date: z.string().date('Data inválida'), penalize: z.boolean().default(true) }).parse(req.body);
    res.json(await transaction((db) => service.changeDueDate(db, id.parse(req.params.id), data, req.user.id)));
  })
  .post('/payments/:id/reverse', requireRole('ADMIN'), idempotent((req, db) =>
    service.reverseReceipt(db, id.parse(req.params.id), required(150).parse(req.body.reason), req.user.id)));
