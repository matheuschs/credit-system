import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../config/database.js';
import { authenticate } from '../../middlewares/auth.middleware.js';
import { LOW_STOCK } from '../../utils/stock.js';
import { crud, insert } from '../../utils/crud.js';
import { money, optional, required } from '../../utils/fields.js';
import { transaction } from '../../utils/transaction.js';
import { moveStock } from '../stock/stock.service.js';

const schema = z.object({ code: optional(50), name: required(150), description: optional(1000), cost_price: money, sale_price: money });
const initial = z.coerce.number().int('Use peças inteiras').min(0).max(1000000);

const create = (req) => transaction(async (client) => {
  const quantity = initial.parse(req.body.initial_quantity ?? 0);
  const product = await insert(client, 'products', schema.parse(req.body));
  if (quantity) await moveStock(client, { productId: product.id, delta: quantity, type: 'INITIAL', userId: req.user.id });
  return { ...product, stock_quantity: quantity };
});

const base = crud({
  table: 'products', schema, create, nameColumn: 'name', searchColumns: ['name', 'code'],
  adminWrites: true, adminColumns: ['cost_price'],
});

const PAGE = 10;
const filter = z.object({
  q: z.string().trim().max(100).optional(), status: z.enum(['active', 'inactive', 'all']).default('active'),
  stock: z.enum(['all', 'out', 'low', 'ok']).default('all'), page: z.coerce.number().int().min(1).default(1),
});
const STOCK_SQL = { out: 'stock_quantity <= 0', low: `stock_quantity BETWEEN 1 AND ${LOW_STOCK}`, ok: `stock_quantity > ${LOW_STOCK}` };

export const productsRoutes = Router()
  // lista com filtros e páginas, para a tela de produtos
  .get('/list', authenticate, async (req, res) => {
    const f = filter.parse(req.query);
    const where = [];
    const params = [`%${(f.q ?? '').replace(/[\\%_]/g, '\\$&')}%`];
    where.push('(name ILIKE $1 OR code ILIKE $1)');
    if (f.status !== 'all') where.push(f.status === 'active' ? 'active' : 'NOT active');
    if (f.stock !== 'all') where.push(STOCK_SQL[f.stock]);
    const { rows } = await pool.query(
      `SELECT id, code, name, description, cost_price, sale_price, stock_quantity, active, count(*) OVER ()::int AS total_rows
       FROM products WHERE ${where.join(' AND ')} ORDER BY name, id LIMIT ${PAGE} OFFSET ${(f.page - 1) * PAGE}`, params);
    if (req.user.role !== 'ADMIN') rows.forEach((r) => delete r.cost_price);
    res.json({ rows, count: rows[0]?.total_rows ?? 0, page_size: PAGE });
  })
  .get('/summary', authenticate, async (req, res) => {
    const { rows: [r] } = await pool.query(
      `SELECT (count(*) FILTER (WHERE active))::int AS active_count, (count(*) FILTER (WHERE NOT active))::int AS inactive_count,
         (count(*) FILTER (WHERE active AND ${STOCK_SQL.out}))::int AS out_count,
         (count(*) FILTER (WHERE active AND ${STOCK_SQL.low}))::int AS low_count,
         (count(*) FILTER (WHERE active AND ${STOCK_SQL.ok}))::int AS ok_count,
         coalesce(sum(stock_quantity) FILTER (WHERE active AND stock_quantity > 0), 0)::int AS units,
         coalesce(sum(stock_quantity * cost_price) FILTER (WHERE active AND stock_quantity > 0), 0)::numeric(14,2) AS cost_value,
         coalesce(sum(stock_quantity * sale_price) FILTER (WHERE active AND stock_quantity > 0), 0)::numeric(14,2) AS sale_value
       FROM products`);
    if (req.user.role !== 'ADMIN') { delete r.cost_value; }
    res.json(r);
  })
  .use(base);
