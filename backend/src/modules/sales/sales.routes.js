import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../config/database.js';
import { env } from '../../config/env.js';
import { authenticate, requireRole } from '../../middlewares/auth.middleware.js';
import { id, money, required } from '../../utils/fields.js';
import { maskCpf } from '../../utils/pii.js';
import { idempotent } from '../../utils/idempotency.js';
import * as service from './sales.service.js';
import { scoresOf } from '../credit/credit.service.js';

const positive = money.refine((v) => Number(v) > 0, 'O valor deve ser maior que zero');
const draft = z.object({
  customer_id: z.union([id, z.literal('')]).nullish(),
  discount: money.default('0'),
  items: z.array(z.object({ product_id: id, quantity: z.coerce.number().int('Use peças inteiras').min(1).max(100000) }))
    .min(1, 'Inclua ao menos um item').max(200)
    .refine((items) => new Set(items.map((i) => i.product_id)).size === items.length, 'Há produto repetido nos itens'),
});
const confirmation = z.object({ payments: z.array(z.object({ payment_method_id: id, amount: positive })).max(10),
  plan: z.object({ installments: z.coerce.number().int().min(1).max(60), due_date: z.string().date('Informe o primeiro vencimento') }).optional(),
});
const cancellation = z.object({ reason: required(150), return_stock: z.boolean().default(false), reverse_payments: z.boolean().default(false) });
const admin = requireRole('ADMIN');

export const salesRoutes = Router()
  .use(authenticate)
  .get('/options', async (req, res) => {
    const [customers, products, methods] = await Promise.all([
      pool.query('SELECT id, full_name, cpf FROM customers WHERE active ORDER BY full_name'),
      pool.query('SELECT id, name, sale_price, stock_quantity FROM products WHERE active ORDER BY name'),
      pool.query('SELECT id, name FROM payment_methods WHERE active ORDER BY id'),
    ]);
    const scores = await scoresOf(pool, customers.rows.map((c) => c.id));
    const withScore = customers.rows.map((c) => ({
      ...c, cpf: req.user.role === 'ADMIN' ? c.cpf : maskCpf(c.cpf),
      score: scores.get(c.id)?.score ?? null, band: scores.get(c.id)?.band ?? null,
    }));
    res.json({ customers: withScore, products: products.rows, methods: methods.rows });
  })
  .get('/receivables', admin, async (req, res) => {
    const { rows } = await pool.query(
      `SELECT p.id, p.sale_id, p.amount, m.name AS method FROM payments p JOIN payment_methods m ON m.id = p.payment_method_id
       WHERE p.status = 'PENDING' ORDER BY p.id`,
    );
    res.json(rows);
  })
  .post('/payments/:id/receive', admin, idempotent((req, db) => {
    const body = z.object({ amount: positive.optional() }).parse(req.body);
    return service.receive(db, id.parse(req.params.id), body.amount, req.user.id);
  }))
  .get('/', async (req, res) => {
    const f = z.object({
      from: z.string().date().optional(), to: z.string().date().optional(),
      status: z.enum(['DRAFT', 'CONFIRMED', 'CANCELLED']).optional(),
      customer_id: id.optional(), q: z.string().trim().max(100).optional(),
      page: z.coerce.number().int().min(1).max(100000).default(1),
    }).parse(req.query);
    const params = [env.STORE_TIMEZONE];
    const where = [];
    const add = (sql, value) => { params.push(value); where.push(sql.replace('?', `$${params.length}`)); };
    if (f.from) add("(coalesce(s.sold_at, s.created_at) AT TIME ZONE $1)::date >= ?", f.from);
    if (f.to) add("(coalesce(s.sold_at, s.created_at) AT TIME ZONE $1)::date <= ?", f.to);
    if (f.status) add('s.status = ?', f.status);
    if (f.customer_id) add('s.customer_id = ?', f.customer_id);
    if (f.q) add("(s.id::text || ' ' || coalesce(c.full_name, '')) ILIKE ?", `%${f.q.replace(/[\\%_]/g, '\\$&')}%`);
    const w = where.join(' AND ');
    const PAGE = 10;
    params.push((f.page - 1) * PAGE);
    const { rows } = await pool.query(
      `SELECT s.id, s.customer_id, c.full_name AS customer, s.discount, s.total_amount, s.status,
         to_char(coalesce(s.sold_at, s.created_at) AT TIME ZONE $1, 'YYYY-MM-DD') AS sale_date,
         count(*) OVER ()::int AS total_rows
       FROM sales s LEFT JOIN customers c ON c.id = s.customer_id ${w ? `WHERE ${w}` : ''}
       ORDER BY s.id DESC LIMIT ${PAGE} OFFSET $${params.length}`, params);
    const count = rows[0]?.total_rows ?? 0;
    res.json({ rows: rows.map((r) => { delete r.total_rows; return r; }), count, page_size: PAGE });
  })
  .get('/:id', async (req, res) => {
    const { rows } = await pool.query('SELECT product_id, quantity, unit_price FROM sale_items WHERE sale_id = $1 ORDER BY id', [id.parse(req.params.id)]);
    res.json(rows);
  })
  .post('/', idempotent((req, db) => service.saveDraft(db, null, draft.parse(req.body), req.user)))
  .post('/:id', idempotent((req, db) => service.saveDraft(db, id.parse(req.params.id), draft.parse(req.body), req.user)))
  .post('/:id/confirm', idempotent((req, db) => service.confirm(db, id.parse(req.params.id), confirmation.parse(req.body), req.user.id)))
  .post('/:id/cancel', idempotent((req, db) => service.cancel(db, id.parse(req.params.id), cancellation.parse(req.body), req.user)));
