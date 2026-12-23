import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../config/database.js';
import { authenticate, requireRole } from '../../middlewares/auth.middleware.js';
import { AppError } from '../../utils/AppError.js';
import { id, money, required } from '../../utils/fields.js';
import { idempotent } from '../../utils/idempotency.js';
import { location } from '../cash/cash.routes.js';
import * as service from './purchases.service.js';

const draft = z.object({
  supplier_id: id,
  purchase_date: z.string().date('Data inválida'),
  items: z.array(z.object({
    product_id: id,
    quantity: z.coerce.number().int('Use peças inteiras').min(1, 'Informe a quantidade').max(1000000),
    unit_cost: money,
  })).min(1, 'Inclua ao menos um item').max(200)
    .refine((items) => new Set(items.map((i) => i.product_id)).size === items.length, 'Há produto repetido nos itens'),
});
const payment = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('CASH'), payment_method_id: id, money_location: location }),
  z.object({ mode: z.literal('TERM'), installments: z.coerce.number().int().min(1).max(360), due_date: z.string().date('Informe o vencimento') }),
]);

export const purchasesRoutes = Router()
  .use(authenticate, requireRole('ADMIN'))
  .get('/options', async (req, res) => {
    const suppliers = await pool.query('SELECT id, name FROM suppliers WHERE active ORDER BY name');
    const products = await pool.query('SELECT id, name, cost_price FROM products WHERE active ORDER BY name');
    res.json({ suppliers: suppliers.rows, products: products.rows });
  })
  .get('/', async (req, res) => {
    const f = z.object({
      from: z.string().date().optional(), to: z.string().date().optional(),
      status: z.enum(['DRAFT', 'CONFIRMED', 'CANCELLED']).optional(),
      supplier_id: id.optional(), q: z.string().trim().max(100).optional(),
      page: z.coerce.number().int().min(1).max(100000).default(1),
    }).parse(req.query);
    const params = [];
    const where = [];
    const add = (sql, value) => { params.push(value); where.push(sql.replace('?', `$${params.length}`)); };
    if (f.from) add('p.purchase_date >= ?', f.from);
    if (f.to) add('p.purchase_date <= ?', f.to);
    if (f.status) add('p.status = ?', f.status);
    if (f.supplier_id) add('p.supplier_id = ?', f.supplier_id);
    if (f.q) add("(p.id::text || ' ' || coalesce(s.name, '')) ILIKE ?", `%${f.q.replace(/[\\%_]/g, '\\$&')}%`);
    const PAGE = 10;
    params.push((f.page - 1) * PAGE);
    const { rows } = await pool.query(
      `SELECT p.id, p.supplier_id, s.name AS supplier, to_char(p.purchase_date, 'YYYY-MM-DD') AS purchase_date, p.total_amount, p.status,
         count(*) OVER ()::int AS total_rows
       FROM purchases p JOIN suppliers s ON s.id = p.supplier_id ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY p.id DESC LIMIT ${PAGE} OFFSET $${params.length}`, params);
    const count = rows[0]?.total_rows ?? 0;
    res.json({ rows: rows.map((r) => { delete r.total_rows; return r; }), count, page_size: PAGE });
  })
  .get('/:id', async (req, res) => {
    const { rows } = await pool.query('SELECT product_id, quantity, unit_cost FROM purchase_items WHERE purchase_id = $1 ORDER BY id', [id.parse(req.params.id)]);
    if (!rows.length) throw new AppError(404, 'Compra não encontrada');
    res.json(rows);
  })
  .post('/', idempotent((req, db) => service.saveDraft(db, null, draft.parse(req.body), req.user.id)))
  .post('/:id', idempotent((req, db) => service.saveDraft(db, id.parse(req.params.id), draft.parse(req.body), req.user.id)))
  .post('/:id/confirm', idempotent((req, db) => service.confirm(db, id.parse(req.params.id), payment.parse(req.body), req.user.id)))
  .post('/:id/cancel', idempotent((req, db) => service.cancel(db, id.parse(req.params.id), required(150).parse(req.body.reason), req.user.id)));
