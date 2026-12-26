import { env } from '../../config/env.js';
import { AppError } from '../../utils/AppError.js';
import { insert } from '../../utils/crud.js';
import { customerScore } from './score.js';

const cents = (value) => Math.round(Number(value ?? 0) * 100);
const decimal = (value) => (value / 100).toFixed(2);
const forbidden = () => new AppError(403, 'Somente o empresário pode fazer isso');

// Data do lançamento (meio-dia no fuso da loja). Antes do saldo inicial do caixa, o valor
// entra só na ficha: o dinheiro daquela época já está no saldo informado.
export async function stamp(db, day) {
  if (!day) return { ts: new Date(), history: false };
  const { rows: [r] } = await db.query(
    `SELECT (($1::date + time '12:00') AT TIME ZONE $2) AS ts,
       $1::date <= (now() AT TIME ZONE $2)::date AS valid, $1::date = (now() AT TIME ZONE $2)::date AS today,
       coalesce((SELECT min(occurred_at) FROM cash_transactions WHERE source_type = 'OPENING'), '-infinity') > (($1::date + time '12:00') AT TIME ZONE $2) AS history`,
    [day, env.STORE_TIMEZONE]);
  if (!r.valid) throw new AppError(422, 'A data não pode ser futura');
  return r.today ? { ts: new Date(), history: false } : { ts: r.ts, history: r.history };
}

async function createInstallments(db, saleId, financed, count, firstDue, offset = 0) {
  if (financed < count) throw new AppError(422, 'Há parcelas demais para este valor');
  await db.query(
    `INSERT INTO installments (sale_id, number, amount, due_date)
     SELECT $1::bigint, n + $5::int, (($2::int / $3::int) + CASE WHEN n = $3::int THEN $2::int % $3::int ELSE 0 END) / 100.0,
       ($4::date + make_interval(months => n - 1))::date
     FROM generate_series(1, $3::int) n`, [saleId, financed, count, firstDue, offset]);
}

export async function receiveInstallments(db, customerId, data, user) {
  const adjustments = new Map((data.adjustments ?? []).map((a) => [a.installment_id, a]));
  const chosen = data.installment_ids?.length ? new Set(data.installment_ids) : null;
  // só o empresário escolhe parcelas, altera encargos ou informa outra data
  if (user.role !== 'ADMIN' && (chosen || adjustments.size || data.paid_on)) throw forbidden();
  const when = await stamp(db, data.paid_on);
  const saleId = data.sale_id ?? null;

  // trava as parcelas do cliente antes de ler os saldos
  await db.query(
    `SELECT i.id FROM installments i JOIN sales s ON s.id = i.sale_id
     WHERE s.customer_id = $1 AND i.status = 'ACTIVE' AND ($2::bigint IS NULL OR i.sale_id = $2) ORDER BY i.id FOR UPDATE OF i`, [customerId, saleId]);
  const { rows } = await db.query(
    `SELECT id, balance FROM v_installment_balances WHERE customer_id = $1 AND status = 'ACTIVE' AND balance > 0
     AND ($2::bigint IS NULL OR sale_id = $2) ORDER BY due_date, id`, [customerId, saleId]);

  let remaining = cents(data.amount);
  const allocations = [];
  for (const row of rows) {
    if (!remaining || (chosen && !chosen.has(row.id))) continue;
    const extra = adjustments.get(row.id) ?? {};
    const due = cents(row.balance) + cents(extra.interest) + cents(extra.fine) - cents(extra.discount);
    if (due <= 0) throw new AppError(422, 'O desconto não pode zerar a parcela sem pagamento');
    const amount = Math.min(remaining, due);
    remaining -= amount;
    allocations.push({
      installment_id: row.id, amount: decimal(amount), interest_amount: decimal(cents(extra.interest)),
      fine_amount: decimal(cents(extra.fine)), discount_amount: decimal(cents(extra.discount)),
    });
    adjustments.delete(row.id);
  }
  if (remaining) throw new AppError(422, 'O valor é maior que o saldo das parcelas');
  if (adjustments.size) throw new AppError(422, 'Há juros, multa ou desconto em parcela que não receberia pagamento');

  const { rows: [method] } = await db.query('SELECT code FROM payment_methods WHERE id = $1 AND active', [data.payment_method_id]);
  if (!method) throw new AppError(422, 'Forma de pagamento inválida');
  const card = method.code.endsWith('_CARD');
  const payment = await insert(db, 'payments', {
    kind: 'INSTALLMENT', customer_id: customerId, payment_method_id: data.payment_method_id, amount: data.amount,
    status: card ? 'PENDING' : 'VALID', paid_at: card ? null : when.ts, created_at: when.ts,
    received_amount: card ? null : data.amount, user_id: user.id,
  });
  for (const a of allocations) await insert(db, 'payment_allocations', { payment_id: payment.id, ...a });
  if (!card && !when.history && !data.noCash) {
    await insert(db, 'cash_transactions', {
      direction: 'IN', amount: data.amount, occurred_at: when.ts, money_location: method.code === 'CASH' ? 'DRAWER' : 'BANK',
      payment_method_id: data.payment_method_id, source_type: 'PAYMENT', payment_id: payment.id,
      description: 'Recebimento de crediário', user_id: user.id,
    });
  }
  return { id: payment.id, allocations: allocations.length };
}

export async function reverseReceipt(db, paymentId, reason, userId) {
  const { rows: [payment] } = await db.query(
    "SELECT * FROM payments WHERE id = $1 AND kind = 'INSTALLMENT' AND status <> 'REVERSED' FOR UPDATE", [paymentId]);
  if (!payment) throw new AppError(422, 'Recebimento não encontrado ou já estornado');
  await db.query(
    'SELECT i.id FROM installments i JOIN payment_allocations a ON a.installment_id = i.id WHERE a.payment_id = $1 ORDER BY i.id FOR UPDATE OF i', [paymentId]);
  await db.query("UPDATE payments SET status = 'REVERSED', reversed_at = now(), reversed_by = $2, reversal_reason = $3 WHERE id = $1", [paymentId, userId, reason]);
  const negative = await db.query(
    'SELECT 1 FROM v_installment_balances v JOIN payment_allocations a ON a.installment_id = v.id WHERE a.payment_id = $1 AND v.balance < 0', [paymentId]);
  if (negative.rowCount) throw new AppError(422, 'Estorne primeiro os recebimentos posteriores dessas parcelas');
  await db.query(
    `INSERT INTO cash_transactions (direction, amount, money_location, payment_method_id, source_type, payment_id, reversal_of_id, description, user_id)
     SELECT 'OUT', amount, money_location, payment_method_id, source_type, payment_id, id, $2, $3
     FROM cash_transactions WHERE payment_id = $1 AND reversal_of_id IS NULL`,
    [paymentId, `Estorno de crediário: ${reason}`, userId]);
  return { id: paymentId, status: 'REVERSED' };
}

// editar uma linha da ficha = estornar o lançamento antigo e lançar o novo, tudo ou nada
export async function editLine(db, paymentId, { amount, date }, user) {
  const { rows: [payment] } = await db.query(
    "SELECT * FROM payments WHERE id = $1 AND kind = 'INSTALLMENT' AND status <> 'REVERSED' FOR UPDATE", [paymentId]);
  if (!payment) throw new AppError(422, 'Recebimento não encontrado ou já estornado');
  const { rows: [info] } = await db.query(
    `SELECT count(DISTINCT i.sale_id)::int AS sales, min(i.sale_id) AS sale_id,
       coalesce(sum(a.interest_amount + a.fine_amount + a.discount_amount), 0) AS extras,
       array_agg(a.installment_id ORDER BY a.installment_id) AS installment_ids
     FROM payment_allocations a JOIN installments i ON i.id = a.installment_id WHERE a.payment_id = $1`, [paymentId]);
  if (info.sales !== 1) throw new AppError(422, 'Este recebimento cobre mais de uma venda. Estorne e lance de novo');
  if (Number(info.extras)) throw new AppError(422, 'Este recebimento tem juros, multa ou desconto. Estorne e lance de novo');
  await reverseReceipt(db, paymentId, 'Editado na ficha', user.id);
  return receiveInstallments(db, payment.customer_id, {
    payment_method_id: payment.payment_method_id, amount, sale_id: info.sale_id,
    installment_ids: info.installment_ids, paid_on: date,
  }, user);
}

export async function createSheet(db, customerId, d, user) {
  const { rows: [customer] } = await db.query('SELECT 1 FROM customers WHERE id = $1 AND active', [customerId]);
  if (!customer) throw new AppError(404, 'Cliente não encontrado ou inativo');
  const total = cents(d.total);
  const down = cents(d.down?.amount);
  if (down >= total) throw new AppError(422, 'A entrada deve ser menor que o valor total');
  const sold = await stamp(db, d.sold_on);
  const sale = await insert(db, 'sales', {
    customer_id: customerId, user_id: user.id, subtotal: decimal(total), discount: '0', financed_amount: decimal(total - down),
    status: 'CONFIRMED', sold_at: sold.ts, manual: true, description: d.description,
  });
  if (down) {
    const when = await stamp(db, d.down.paid_on ?? d.sold_on);
    const { rows: [method] } = await db.query('SELECT code FROM payment_methods WHERE id = $1 AND active', [d.down.payment_method_id]);
    if (!method) throw new AppError(422, 'Forma de pagamento inválida');
    const card = method.code.endsWith('_CARD');
    const payment = await insert(db, 'payments', {
      sale_id: sale.id, payment_method_id: d.down.payment_method_id, amount: d.down.amount, status: card ? 'PENDING' : 'VALID',
      paid_at: card ? null : when.ts, created_at: when.ts, received_amount: card ? null : d.down.amount, user_id: user.id,
    });
    if (!card && !when.history) {
      await insert(db, 'cash_transactions', {
        direction: 'IN', amount: d.down.amount, occurred_at: when.ts, money_location: method.code === 'CASH' ? 'DRAWER' : 'BANK',
        payment_method_id: d.down.payment_method_id, source_type: 'PAYMENT', payment_id: payment.id, description: `Entrada da ficha nº ${sale.id}`, user_id: user.id,
      });
    }
  }
  await createInstallments(db, sale.id, total - down, d.installments, d.first_due_date);
  return { id: sale.id };
}

export async function updateSheet(db, saleId, d) {
  const sold = d.sold_on ? await stamp(db, d.sold_on) : null;
  const { rowCount } = await db.query(
    "UPDATE sales SET description = coalesce($2, description), sold_at = coalesce($3, sold_at) WHERE id = $1 AND status = 'CONFIRMED'",
    [saleId, d.description ?? null, sold?.ts ?? null]);
  if (!rowCount) throw new AppError(404, 'Ficha não encontrada');
  return { id: saleId };
}

// refaz as parcelas (e, em venda avulsa, o valor total) enquanto nada foi recebido nelas
export async function redoPlan(db, saleId, d) {
  const { rows: [sale] } = await db.query("SELECT * FROM sales WHERE id = $1 AND status = 'CONFIRMED' FOR UPDATE", [saleId]);
  if (!sale) throw new AppError(404, 'Ficha não encontrada');
  await db.query('SELECT id FROM installments WHERE sale_id = $1 ORDER BY id FOR UPDATE', [saleId]);
  const used = await db.query(
    `SELECT 1 FROM payment_allocations a JOIN installments i ON i.id = a.installment_id JOIN payments p ON p.id = a.payment_id
     WHERE i.sale_id = $1 AND p.status <> 'REVERSED' LIMIT 1`, [saleId]);
  if (used.rowCount) throw new AppError(422, 'Já há recebimentos nas parcelas. Estorne-os antes de refazer o plano');
  if (d.total && !sale.manual) throw new AppError(422, 'O valor de uma venda com produtos não pode ser alterado aqui');
  const total = d.total ? cents(d.total) : cents(sale.total_amount);
  const { rows: [paid] } = await db.query("SELECT coalesce(sum(amount), 0) AS down FROM payments WHERE sale_id = $1 AND status <> 'REVERSED'", [saleId]);
  const financed = total - cents(paid.down);
  if (financed <= 0) throw new AppError(422, 'O valor total deve ser maior que a entrada');
  if (d.total) await db.query('UPDATE sales SET subtotal = $2 WHERE id = $1', [saleId, decimal(total)]);
  await db.query('UPDATE sales SET financed_amount = $2 WHERE id = $1', [saleId, decimal(financed)]);
  const { rows: [last] } = await db.query('SELECT coalesce(max(number), 0) AS n FROM installments WHERE sale_id = $1', [saleId]);
  await db.query("UPDATE installments SET status = 'CANCELLED' WHERE sale_id = $1", [saleId]);
  await createInstallments(db, saleId, financed, d.installments, d.first_due_date, last.n);
  return { id: saleId };
}

export async function sheetsOf(db, customerId) {
  const tz = env.STORE_TIMEZONE;
  const { rows: sales } = await db.query(
    `SELECT s.id, s.manual, s.total_amount, s.description, to_char(s.sold_at AT TIME ZONE $2, 'YYYY-MM-DD') AS sold_on,
       (SELECT string_agg(pr.name || ' x' || si.quantity, ', ' ORDER BY si.id) FROM sale_items si JOIN products pr ON pr.id = si.product_id WHERE si.sale_id = s.id) AS products
     FROM sales s WHERE s.customer_id = $1 AND s.status = 'CONFIRMED' AND EXISTS (SELECT 1 FROM installments i WHERE i.sale_id = s.id)
     ORDER BY s.id`, [customerId, tz]);
  if (!sales.length) return [];
  const ids = sales.map((s) => s.id);
  const { rows: installments } = await db.query(
    `SELECT id, sale_id, number, amount, balance, to_char(due_date, 'YYYY-MM-DD') AS due_date,
       (SELECT count(*)::int FROM due_date_changes c WHERE c.installment_id = v.id) AS changes
     FROM v_installment_balances v WHERE sale_id = ANY($1) AND status = 'ACTIVE' ORDER BY sale_id, number`, [ids]);
  const { rows: lines } = await db.query(
    `SELECT p.id, 'DOWN' AS type, p.sale_id, p.amount, p.status, p.created_at, 0 AS extras, false AS shared FROM payments p
       WHERE p.sale_id = ANY($1) AND p.status <> 'REVERSED'
     UNION ALL
     SELECT p.id, 'PAYMENT', i.sale_id, sum(a.amount), p.status, p.created_at, sum(a.interest_amount + a.fine_amount - a.discount_amount),
       (SELECT count(DISTINCT i2.sale_id) > 1 FROM payment_allocations a2 JOIN installments i2 ON i2.id = a2.installment_id WHERE a2.payment_id = p.id)
     FROM payment_allocations a JOIN installments i ON i.id = a.installment_id JOIN payments p ON p.id = a.payment_id
     WHERE i.sale_id = ANY($1) AND p.status <> 'REVERSED' GROUP BY p.id, i.sale_id
     ORDER BY created_at, id`, [ids]);
  const { rows: [now] } = await db.query("SELECT to_char(now() AT TIME ZONE $1, 'YYYY-MM') AS month", [tz]);
  const days = await db.query("SELECT id, to_char(created_at AT TIME ZONE $2, 'YYYY-MM-DD') AS day FROM payments WHERE id = ANY($1)", [lines.map((l) => l.id), tz]);
  const dayOf = new Map(days.rows.map((r) => [r.id, r.day]));
  return sales.map((s) => {
    const own = lines.filter((l) => l.sale_id === s.id).map((l) => ({ ...l, day: dayOf.get(l.id), extras: String(l.extras) }));
    const open = installments.filter((i) => i.sale_id === s.id);
    const sum = (list) => decimal(list.reduce((acc, l) => acc + cents(l.amount), 0));
    return {
      ...s, lines: own, installments: open,
      remaining: decimal(open.reduce((acc, i) => acc + cents(i.balance), 0)),
      paid_total: sum(own), paid_month: sum(own.filter((l) => l.day.startsWith(now.month))),
    };
  });
}

// scores dos clientes informados (ou de todos), calculados a partir das parcelas e dos pagamentos
export async function scoresOf(db, customerIds) {
  const tz = env.STORE_TIMEZONE;
  const { rows } = await db.query(
    `SELECT s.customer_id, i.id, i.sale_id, i.number, i.amount, to_char(i.due_date, 'YYYY-MM-DD') AS due,
       (SELECT count(*)::int FROM due_date_changes c WHERE c.installment_id = i.id AND c.penalize) AS changes,
       coalesce(json_agg(json_build_object('day', to_char(p.created_at AT TIME ZONE $1, 'YYYY-MM-DD'),
         'credited', GREATEST(0, a.amount - a.interest_amount - a.fine_amount + a.discount_amount)) ORDER BY p.created_at)
         FILTER (WHERE p.id IS NOT NULL), '[]') AS pays
     FROM installments i JOIN sales s ON s.id = i.sale_id AND s.status = 'CONFIRMED'
     LEFT JOIN payment_allocations a ON a.installment_id = i.id
     LEFT JOIN payments p ON p.id = a.payment_id AND p.status <> 'REVERSED'
     WHERE i.status = 'ACTIVE' AND ($2::bigint[] IS NULL OR s.customer_id = ANY($2))
     GROUP BY s.customer_id, i.id`, [tz, customerIds ?? null]);
  const { rows: [now] } = await db.query("SELECT to_char(now() AT TIME ZONE $1, 'YYYY-MM-DD') AS today", [tz]);
  const byCustomer = new Map();
  for (const r of rows) byCustomer.set(r.customer_id, [...(byCustomer.get(r.customer_id) ?? []), { ...r, pays: r.pays }]);
  return new Map([...byCustomer].map(([id, list]) => [id, customerScore(list, now.today)]));
}

export async function changeDueDate(db, installmentId, { due_date, penalize }, userId) {
  const { rows: [i] } = await db.query(
    "SELECT id, to_char(due_date, 'YYYY-MM-DD') AS old FROM installments WHERE id = $1 AND status = 'ACTIVE' FOR UPDATE", [installmentId]);
  if (!i) throw new AppError(404, 'Parcela não encontrada');
  if (i.old === due_date) throw new AppError(422, 'O vencimento já é essa data');
  await db.query('UPDATE installments SET due_date = $2 WHERE id = $1', [installmentId, due_date]);
  await insert(db, 'due_date_changes', { installment_id: installmentId, old_due: i.old, new_due: due_date, penalize, user_id: userId });
  return { id: installmentId };
}
