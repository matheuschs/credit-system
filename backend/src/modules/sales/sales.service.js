import { AppError } from '../../utils/AppError.js';
import { insert } from '../../utils/crud.js';
import { moveStock } from '../stock/stock.service.js';

const cents = (value) => Math.round(Number(value) * 100);
const forbidden = () => new AppError(403, 'Somente o empresário pode fazer isso');

async function lock(db, id, statuses) {
  const { rows: [sale] } = await db.query('SELECT * FROM sales WHERE id = $1 FOR UPDATE', [id]);
  if (!sale) throw new AppError(404, 'Venda não encontrada');
  if (!statuses.includes(sale.status)) throw new AppError(422, 'A situação atual da venda não permite esta ação');
  return sale;
}
const itemsOf = async (db, id) => (await db.query('SELECT * FROM sale_items WHERE sale_id = $1 ORDER BY product_id', [id])).rows;

export async function saveDraft(db, id, { items, customer_id, discount }, user) {
  const current = id ? await lock(db, id, ['DRAFT']) : null;
  if (user.role !== 'ADMIN') {
    if (cents(discount) !== 0) throw forbidden();
    if (current && String(current.user_id) !== String(user.id)) throw forbidden();
  }
  if (customer_id) {
    const { rowCount } = await db.query('SELECT 1 FROM customers WHERE id = $1 AND active', [customer_id]);
    if (!rowCount) throw new AppError(422, 'Cliente não encontrado ou inativo');
  }
  const saleId = id ?? (await insert(db, 'sales', { user_id: user.id })).id;
  // o preço vem do cadastro; no rascunho já existente, mantém o preço combinado
  const previous = new Map((await itemsOf(db, saleId)).map((i) => [i.product_id, i.unit_price]));
  await db.query('DELETE FROM sale_items WHERE sale_id = $1', [saleId]);
  let subtotal = 0;
  for (const item of items) {
    const { rows: [product] } = await db.query('SELECT sale_price, cost_price FROM products WHERE id = $1 AND active', [item.product_id]);
    if (!product) throw new AppError(422, 'Produto não encontrado ou inativo');
    const price = previous.get(item.product_id) ?? product.sale_price;
    subtotal += cents(price) * item.quantity;
    await insert(db, 'sale_items', { sale_id: saleId, ...item, unit_price: price, unit_cost: product.cost_price });
  }
  if (cents(discount) > subtotal) throw new AppError(422, 'O desconto é maior que o valor da venda');
  const { rows } = await db.query(
    'UPDATE sales SET customer_id = $2, subtotal = $3, discount = $4 WHERE id = $1 RETURNING id, total_amount, status',
    [saleId, customer_id || null, (subtotal / 100).toFixed(2), discount],
  );
  return rows[0];
}

async function toCash(db, payment, location, userId, saleId) {
  await insert(db, 'cash_transactions', {
    direction: 'IN', amount: payment.received_amount, money_location: location, payment_method_id: payment.payment_method_id,
    source_type: 'PAYMENT', payment_id: payment.id, description: saleId ? `Venda nº ${saleId}` : 'Recebimento de crediário', user_id: userId,
  });
}

export async function confirm(db, id, { payments, plan }, user) {
  const sale = await lock(db, id, ['DRAFT']);
  if (user.role !== 'ADMIN' && String(sale.user_id) !== String(user.id)) throw forbidden();
  const userId = user.id;
  const paid = payments.reduce((sum, p) => sum + cents(p.amount), 0);
  const financed = cents(sale.total_amount) - paid;
  if (!cents(sale.total_amount) || financed < 0) throw new AppError(422, 'Os pagamentos não podem passar do total da venda');
  if (!financed !== !plan) throw new AppError(422, 'Pagamentos e parcelas devem somar o total da venda');
  if (financed) {
    if (!sale.customer_id) throw new AppError(422, 'Venda no crediário exige cliente cadastrado');
    const { rowCount } = await db.query('SELECT 1 FROM customers WHERE id = $1 AND active', [sale.customer_id]);
    if (!rowCount) throw new AppError(422, 'Cliente não encontrado ou inativo');
    if (financed < plan.installments) throw new AppError(422, 'Há parcelas demais para este valor');
    // a sobra dos centavos vai para a última parcela
    await db.query(
      `INSERT INTO installments (sale_id, number, amount, due_date)
       SELECT $1, n, (($2::int / $3) + CASE WHEN n = $3 THEN $2::int % $3 ELSE 0 END) / 100.0,
         ($4::date + make_interval(months => n - 1))::date
       FROM generate_series(1, $3::int) n`, [id, financed, plan.installments, plan.due_date]);
    await db.query('UPDATE sales SET financed_amount = $2 WHERE id = $1', [id, (financed / 100).toFixed(2)]);
  }

  for (const item of await itemsOf(db, id)) {
    await moveStock(db, { productId: item.product_id, delta: -item.quantity, type: 'SALE', reason: `Venda nº ${id}`, userId, saleItemId: item.id });
    await db.query('UPDATE sale_items SET unit_cost = (SELECT cost_price FROM products WHERE id = $2) WHERE id = $1', [item.id, item.product_id]);
  }
  for (const data of payments) {
    const { rows: [method] } = await db.query('SELECT code FROM payment_methods WHERE id = $1 AND active', [data.payment_method_id]);
    if (!method) throw new AppError(422, 'Forma de pagamento inválida');
    const card = method.code.endsWith('_CARD'); // cartão fica a receber
    const payment = await insert(db, 'payments', {
      sale_id: id, ...data, user_id: userId, status: card ? 'PENDING' : 'VALID',
      paid_at: card ? null : new Date(), received_amount: card ? null : data.amount,
    });
    if (!card) await toCash(db, payment, method.code === 'CASH' ? 'DRAWER' : 'BANK', userId, id);
  }
  await db.query("UPDATE sales SET status = 'CONFIRMED', sold_at = now() WHERE id = $1", [id]);
  return { id, status: 'CONFIRMED' };
}

export async function receive(db, paymentId, amount, userId) {
  const { rows: [payment] } = await db.query("SELECT * FROM payments WHERE id = $1 AND status = 'PENDING' FOR UPDATE", [paymentId]);
  if (!payment) throw new AppError(422, 'Recebimento não está pendente');
  const received = amount ?? payment.amount;
  if (cents(received) > cents(payment.amount)) throw new AppError(422, 'O valor recebido é maior que o da venda');
  await db.query("UPDATE payments SET status = 'VALID', paid_at = now(), received_amount = $2 WHERE id = $1", [paymentId, received]);
  await toCash(db, { ...payment, received_amount: received }, 'BANK', userId, payment.sale_id);
  return { id: paymentId, status: 'VALID' };
}

export async function cancel(db, id, { reason, return_stock, reverse_payments }, user) {
  const sale = await lock(db, id, ['DRAFT', 'CONFIRMED']);
  if (sale.status === 'DRAFT' && user.role !== 'ADMIN' && String(sale.user_id) !== String(user.id)) throw forbidden();
  if (sale.status === 'CONFIRMED') {
    if (user.role !== 'ADMIN') throw forbidden();
    if (return_stock) {
      for (const item of await itemsOf(db, id)) {
        const { rows: [original] } = await db.query('SELECT id FROM stock_movements WHERE sale_item_id = $1 AND reversal_of_id IS NULL', [item.id]);
        await moveStock(db, { productId: item.product_id, delta: item.quantity, type: 'REVERSAL', reason: `Cancelamento da venda nº ${id}: ${reason}`, userId: user.id, saleItemId: item.id, reversalOfId: original.id });
      }
    }
    const parts = await db.query('SELECT id FROM installments WHERE sale_id = $1 ORDER BY id FOR UPDATE', [id]);
    if (reverse_payments && parts.rowCount) {
      const received = await db.query(
        "SELECT 1 FROM payment_allocations a JOIN payments p ON p.id = a.payment_id WHERE a.installment_id = ANY($1) AND p.status <> 'REVERSED'",
        [parts.rows.map((r) => r.id)]);
      if (received.rowCount) throw new AppError(422, 'Estorne os recebimentos do crediário antes');
    }
    await db.query("UPDATE installments SET status = 'CANCELLED' WHERE sale_id = $1", [id]);
    // o dinheiro só sai quando a venda foi lançada por engano
    if (reverse_payments) {
      await db.query(
        `INSERT INTO cash_transactions (direction, amount, money_location, payment_method_id, source_type, payment_id, reversal_of_id, description, user_id)
         SELECT 'OUT', c.amount, c.money_location, c.payment_method_id, c.source_type, c.payment_id, c.id, $2, $3
         FROM cash_transactions c JOIN payments p ON p.id = c.payment_id WHERE p.sale_id = $1 AND c.reversal_of_id IS NULL`,
        [id, `Estorno da venda nº ${id}: ${reason}`, user.id],
      );
      await db.query("UPDATE payments SET status = 'REVERSED', reversed_at = now(), reversed_by = $2, reversal_reason = $3 WHERE sale_id = $1", [id, user.id, reason]);
    }
  }
  await db.query("UPDATE sales SET status = 'CANCELLED', cancelled_at = now(), cancelled_by = $2, cancel_reason = $3 WHERE id = $1", [id, user.id, reason]);
  return { id, status: 'CANCELLED' };
}
