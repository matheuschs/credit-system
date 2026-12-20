import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../config/database.js';
import { env } from '../../config/env.js';
import { authenticate, requireRole } from '../../middlewares/auth.middleware.js';
import { LOW_STOCK } from '../../utils/stock.js';
import { scoresOf } from '../credit/credit.service.js';

const day = z.string().date('Data inválida');
const period = z.object({ from: day, to: day }).refine((p) => p.from <= p.to, 'A data inicial é posterior à final');

// $1 = fuso da loja, $2 e $3 = período
const between = (column) => `(${column} AT TIME ZONE $1)::date BETWEEN $2::date AND $3::date`;
// período imediatamente anterior, com a mesma duração, para comparar
const before = (column) => `(${column} AT TIME ZONE $1)::date BETWEEN $2::date - ($3::date - $2::date + 1) AND $2::date - 1`;
const SUMMARY = `SELECT
  (SELECT coalesce(sum(total_amount), 0) FROM sales WHERE status = 'CONFIRMED' AND ${between('sold_at')})::numeric(14,2) AS revenue,
  (SELECT coalesce(sum(received_amount), 0) FROM payments WHERE status = 'VALID' AND ${between('paid_at')})::numeric(14,2) AS received,
  (SELECT coalesce(sum(CASE direction WHEN 'IN' THEN amount ELSE -amount END), 0) FROM cash_transactions)::numeric(14,2) AS cash_balance,
  (SELECT coalesce(sum(amount), 0) FROM payments WHERE status = 'PENDING')::numeric(14,2) AS card_pending,
  (SELECT coalesce(sum(received_amount), 0) FROM payments WHERE status = 'VALID' AND ${before('paid_at')})::numeric(14,2) AS prev_received,
  (SELECT coalesce(sum(amount), 0) FROM expenses WHERE status = 'VALID' AND ${before('paid_at')})::numeric(14,2) AS prev_expenses,
  (SELECT coalesce(sum(e.amount), 0) FROM expenses e JOIN expense_categories c ON c.id = e.category_id
    WHERE e.status = 'VALID' AND c.name = 'Gasolina' AND ${between('e.paid_at')})::numeric(14,2) AS gasoline,
  (SELECT coalesce(sum(balance), 0) FROM v_installment_balances WHERE status = 'ACTIVE' AND due_date BETWEEN $2::date AND $3::date)::numeric(14,2) AS receivable,
  (SELECT coalesce(sum(amount), 0) FROM v_installment_balances WHERE status = 'ACTIVE' AND due_date BETWEEN $2::date AND $3::date)::numeric(14,2) AS scheduled`;
const today = '(now() AT TIME ZONE $1)::date';

export const dashboardRoutes = Router()
  .use(authenticate, requireRole('ADMIN'))
  .get('/', async (req, res) => {
    const { from, to } = period.parse(req.query);
    const tz = env.STORE_TIMEZONE;
    const [summary, credit, accounts, spending, stock] = await Promise.all([
      pool.query(SUMMARY, [tz, from, to]),
      pool.query(
        `SELECT coalesce(sum(balance), 0)::numeric(14,2) AS open, coalesce(sum(balance) FILTER (WHERE due_date < ${today}), 0)::numeric(14,2) AS overdue,
           (count(*) FILTER (WHERE due_date < ${today} AND balance > 0))::int AS overdue_count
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
    // clientes com score, para o quadro de melhores e piores
    const scores = await scoresOf(pool, null);
    const scored = [...scores].filter(([, s]) => s.score != null);
    const people = scored.length ? (await pool.query(
      `SELECT c.id, c.full_name, coalesce(sum(v.balance) FILTER (WHERE v.due_date < ${today} AND v.balance > 0), 0)::numeric(14,2) AS overdue
       FROM customers c LEFT JOIN v_installment_balances v ON v.customer_id = c.id AND v.status = 'ACTIVE'
       WHERE c.id = ANY($2) GROUP BY c.id`, [tz, scored.map(([id]) => id)])).rows : [];
    const ranking = people.map((p) => ({ ...p, score: scores.get(p.id).score, band: scores.get(p.id).band }));
    res.json({ ranking, ...summary.rows[0], credit: credit.rows[0], accounts: accounts.rows[0], spending: spending.rows, low_stock: stock.rows });
  })
  // totais por mês, para o gráfico de evolução
  .get('/series', async (req, res) => {
    const months = z.coerce.number().int().min(1).max(24).default(12).parse(req.query.months);
    const month = (column) => `date_trunc('month', ${column} AT TIME ZONE $1) = m.d`;
    const { rows } = await pool.query(
      `SELECT to_char(m.d, 'YYYY-MM') AS month,
         (SELECT coalesce(sum(received_amount), 0) FROM payments WHERE status = 'VALID' AND ${month('paid_at')})::numeric(14,2) AS received,
         (SELECT coalesce(sum(amount), 0) FROM expenses WHERE status = 'VALID' AND ${month('paid_at')})::numeric(14,2) AS expenses,
         (SELECT coalesce(sum(p.amount), 0) FROM account_payments p JOIN accounts_payable a ON a.id = p.account_id JOIN expense_categories c ON c.id = a.category_id
           WHERE p.status = 'VALID' AND a.purchase_id IS NULL AND c.name <> 'Mercadorias' AND ${month('p.paid_at')})::numeric(14,2) AS accounts,
         (SELECT coalesce(sum(p.amount), 0) FROM account_payments p JOIN accounts_payable a ON a.id = p.account_id JOIN expense_categories c ON c.id = a.category_id
           WHERE p.status = 'VALID' AND (a.purchase_id IS NOT NULL OR c.name = 'Mercadorias') AND ${month('p.paid_at')})::numeric(14,2) AS goods
       FROM generate_series(date_trunc('month', now() AT TIME ZONE $1) - make_interval(months => $2::int - 1), date_trunc('month', now() AT TIME ZONE $1), interval '1 month') AS m(d)
       ORDER BY m.d`, [env.STORE_TIMEZONE, months]);
    res.json(rows);
  });
