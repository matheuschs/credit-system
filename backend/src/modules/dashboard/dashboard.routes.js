import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../config/database.js';
import { env } from '../../config/env.js';
import { authenticate, requireRole } from '../../middlewares/auth.middleware.js';

const day = z.string().date('Data inválida');
const period = z.object({ from: day, to: day }).refine((p) => p.from <= p.to, 'A data inicial é posterior à final');
export const LOW_STOCK = 3;

// $1 = fuso da loja, $2 e $3 = período
const between = (column) => `(${column} AT TIME ZONE $1)::date BETWEEN $2::date AND $3::date`;
const SUMMARY = `SELECT
  (SELECT coalesce(sum(total_amount), 0) FROM sales WHERE status = 'CONFIRMED' AND ${between('sold_at')})::numeric(14,2) AS revenue,
  (SELECT coalesce(sum(received_amount), 0) FROM payments WHERE status = 'VALID' AND ${between('paid_at')})::numeric(14,2) AS received,
  (SELECT coalesce(sum(CASE direction WHEN 'IN' THEN amount ELSE -amount END), 0) FROM cash_transactions)::numeric(14,2) AS cash_balance,
  (SELECT coalesce(sum(amount), 0) FROM payments WHERE status = 'PENDING')::numeric(14,2) AS card_pending`;
const today = '(now() AT TIME ZONE $1)::date';

export const dashboardRoutes = Router()
  .use(authenticate, requireRole('ADMIN'))
  .get('/', async (req, res) => {
    const { from, to } = period.parse(req.query);
    const tz = env.STORE_TIMEZONE;
    const [summary, credit, accounts, spending, stock] = await Promise.all([
      pool.query(SUMMARY, [tz, from, to]),
      pool.query(
        `SELECT coalesce(sum(balance), 0)::numeric(14,2) AS open, coalesce(sum(balance) FILTER (WHERE due_date < ${today}), 0)::numeric(14,2) AS overdue
         FROM v_installment_balances WHERE status = 'ACTIVE'`, [tz]),
      pool.query(
        `SELECT coalesce(sum(balance) FILTER (WHERE due_date < ${today}), 0)::numeric(14,2) AS overdue,
           coalesce(sum(balance) FILTER (WHERE due_date BETWEEN ${today} AND ${today} + 30), 0)::numeric(14,2) AS next_30_days,
           coalesce(sum(balance), 0)::numeric(14,2) AS open
         FROM v_account_balances WHERE status = 'ACTIVE'`, [tz]),
      // contas pagas não são copiadas para gastos: a união não conta nada duas vezes
      pool.query(
        `SELECT kind, classification, sum(amount)::numeric(14,2) AS total FROM (
           SELECT 'EXPENSE' AS kind, classification, amount FROM expenses WHERE status = 'VALID' AND ${between('paid_at')}
           UNION ALL
           SELECT CASE WHEN a.purchase_id IS NOT NULL OR c.name = 'Mercadorias' THEN 'GOODS' ELSE 'ACCOUNT' END, a.classification, p.amount
           FROM account_payments p JOIN accounts_payable a ON a.id = p.account_id JOIN expense_categories c ON c.id = a.category_id
           WHERE p.status = 'VALID' AND ${between('p.paid_at')}
         ) s GROUP BY 1, 2 ORDER BY 1, 2`, [tz, from, to]),
      pool.query('SELECT id, name, stock_quantity FROM products WHERE active AND stock_quantity <= $1 ORDER BY stock_quantity, name LIMIT 50', [LOW_STOCK]),
    ]);
    res.json({ ...summary.rows[0], credit: credit.rows[0], accounts: accounts.rows[0], spending: spending.rows, low_stock: stock.rows });
  });
