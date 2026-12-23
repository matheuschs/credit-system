import { env } from '../../config/env.js';
import { AppError } from '../../utils/AppError.js';
import { insert } from '../../utils/crud.js';
import { payAccount } from '../accounts/accounts.service.js';
import { moveStock } from '../stock/stock.service.js';

async function lock(db, id, statuses) {
  const { rows: [purchase] } = await db.query("SELECT *, to_char(purchase_date, 'YYYY-MM-DD') AS day FROM purchases WHERE id = $1 FOR UPDATE", [id]);
  if (!purchase) throw new AppError(404, 'Compra não encontrada');
  if (!statuses.includes(purchase.status)) throw new AppError(422, 'A situação atual da compra não permite esta ação');
  return purchase;
}
// ordem por produto evita deadlock entre operações simultâneas
const itemsOf = async (db, id) => (await db.query('SELECT * FROM purchase_items WHERE purchase_id = $1 ORDER BY product_id', [id])).rows;

export async function saveDraft(db, id, { items, ...data }, userId) {
  if (id) await lock(db, id, ['DRAFT']);
  const { rowCount } = await db.query('SELECT 1 FROM suppliers WHERE id = $1 AND active', [data.supplier_id]);
  if (!rowCount) throw new AppError(422, 'Fornecedor não encontrado ou inativo');
  for (const item of items) {
    const { rowCount: ok } = await db.query('SELECT 1 FROM products WHERE id = $1 AND active', [item.product_id]);
    if (!ok) throw new AppError(422, 'Produto não encontrado ou inativo');
  }
  const purchaseId = id ?? (await insert(db, 'purchases', { ...data, user_id: userId })).id;
  if (id) {
    await db.query('UPDATE purchases SET supplier_id = $2, purchase_date = $3 WHERE id = $1', [id, data.supplier_id, data.purchase_date]);
    await db.query('DELETE FROM purchase_items WHERE purchase_id = $1', [id]);
  }
  for (const item of items) await insert(db, 'purchase_items', { purchase_id: purchaseId, ...item });
  const { rows } = await db.query(
    'UPDATE purchases SET total_amount = (SELECT sum(line_total) FROM purchase_items WHERE purchase_id = $1) WHERE id = $1 RETURNING id, total_amount, status',
    [purchaseId],
  );
  return rows[0];
}

export async function confirm(db, id, payment, userId) {
  const purchase = await lock(db, id, ['DRAFT']);
  const cents = Math.round(Number(purchase.total_amount) * 100);
  const count = payment.mode === 'CASH' ? 1 : payment.installments;
  if (cents < count) throw new AppError(422, 'O total é pequeno demais para essa compra ser confirmada');

  for (const item of await itemsOf(db, id)) {
    await moveStock(db, { productId: item.product_id, delta: item.quantity, type: 'PURCHASE', reason: `Compra nº ${id}`, userId, purchaseItemId: item.id });
    await db.query('UPDATE products SET cost_price = $2 WHERE id = $1', [item.product_id, item.unit_cost]); // custo da última compra
  }

  // a sobra dos centavos vai para a última parcela
  const { rows: accounts } = await db.query(
    `INSERT INTO accounts_payable (description, supplier_id, purchase_id, classification, category_id, amount, due_date, user_id, installment_number, installment_total)
     SELECT 'Compra nº ' || $1::bigint::text || CASE WHEN $2 > 1 THEN ' (' || n || '/' || $2 || ')' ELSE '' END,
       $3, $1::bigint, c.classification, c.id,
       (($4::int / $2) + CASE WHEN n = $2 THEN $4::int % $2 ELSE 0 END) / 100.0,
       (coalesce($5::date, (now() AT TIME ZONE $6)::date) + make_interval(months => n - 1))::date, $7,
       CASE WHEN $2::int > 1 THEN n END, CASE WHEN $2::int > 1 THEN $2::smallint END
     FROM generate_series(1, $2::int) n, expense_categories c
     WHERE c.classification = 'BUSINESS' AND c.name = 'Mercadorias'
     RETURNING id, amount`,
    [id, count, purchase.supplier_id, cents, payment.due_date ?? null, env.STORE_TIMEZONE, userId],
  );
  if (accounts.length > 1) await db.query('UPDATE accounts_payable SET series_id = $1 WHERE id = ANY($2)', [Math.min(...accounts.map((a) => Number(a.id))), accounts.map((a) => a.id)]);
  if (payment.mode === 'CASH') {
    await payAccount(db, { accountId: accounts[0].id, amount: accounts[0].amount, methodId: payment.payment_method_id, moneyLocation: payment.money_location, userId });
  }
  await db.query("UPDATE purchases SET status = 'CONFIRMED', confirmed_at = now() WHERE id = $1", [id]);
  return { id, status: 'CONFIRMED' };
}

export async function cancel(db, id, reason, userId) {
  const purchase = await lock(db, id, ['DRAFT', 'CONFIRMED']);
  if (purchase.status === 'CONFIRMED') {
    await db.query('SELECT 1 FROM accounts_payable WHERE purchase_id = $1 ORDER BY id FOR UPDATE', [id]);
    const paid = await db.query(
      "SELECT 1 FROM account_payments p JOIN accounts_payable a ON a.id = p.account_id WHERE a.purchase_id = $1 AND p.status = 'VALID'", [id]);
    if (paid.rowCount) throw new AppError(422, 'Estorne os pagamentos na tela Contas antes de cancelar a compra');
    await db.query("UPDATE accounts_payable SET status = 'CANCELLED' WHERE purchase_id = $1", [id]);
    for (const item of await itemsOf(db, id)) {
      const { rows: [original] } = await db.query('SELECT id FROM stock_movements WHERE purchase_item_id = $1 AND reversal_of_id IS NULL', [item.id]);
      await moveStock(db, { productId: item.product_id, delta: -item.quantity, type: 'REVERSAL', reason: `Cancelamento da compra nº ${id}: ${reason}`, userId, purchaseItemId: item.id, reversalOfId: original.id });
    }
  }
  await db.query("UPDATE purchases SET status = 'CANCELLED', cancelled_at = now(), cancelled_by = $2, cancel_reason = $3 WHERE id = $1", [id, userId, reason]);
  return { id, status: 'CANCELLED' };
}
