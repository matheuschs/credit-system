import { AppError } from '../../utils/AppError.js';
import { insert } from '../../utils/crud.js';

export async function payAccount(db, { accountId, amount, methodId, moneyLocation, userId }) {
  const { rows: [account] } = await db.query('SELECT * FROM accounts_payable WHERE id = $1 FOR UPDATE', [accountId]);
  if (!account || account.status !== 'ACTIVE') throw new AppError(422, 'Conta não encontrada ou cancelada');
  const { rows: [check] } = await db.query('SELECT balance >= $2::numeric AS fits FROM v_account_balances WHERE id = $1', [accountId, amount]);
  if (!check.fits) throw new AppError(422, 'O valor é maior que o saldo da conta');
  // no cartão de crédito o dinheiro só sai quando a fatura é paga
  const { rows: [method] } = await db.query("SELECT 1 FROM payment_methods WHERE id = $1 AND active AND code <> 'CREDIT_CARD'", [methodId]);
  if (!method) throw new AppError(422, 'Forma de pagamento não permitida para contas');
  const payment = await insert(db, 'account_payments', { account_id: accountId, payment_method_id: methodId, amount, user_id: userId });
  await insert(db, 'cash_transactions', {
    direction: 'OUT', amount, money_location: moneyLocation, payment_method_id: methodId, source_type: 'ACCOUNT_PAYMENT',
    account_payment_id: payment.id, description: account.description, user_id: userId,
  });
  return payment;
}

export async function reversePayment(db, { paymentId, reason, userId }) {
  const { rows: [payment] } = await db.query(
    `UPDATE account_payments SET status = 'REVERSED', reversed_at = now(), reversed_by = $2, reversal_reason = $3
     WHERE id = $1 AND status = 'VALID' RETURNING *`,
    [paymentId, userId, reason],
  );
  if (!payment) throw new AppError(422, 'Pagamento não encontrado ou já estornado');
  await db.query(
    `INSERT INTO cash_transactions (direction, amount, money_location, payment_method_id, source_type, account_payment_id, reversal_of_id, description, user_id)
     SELECT 'IN', amount, money_location, payment_method_id, source_type, account_payment_id, id, $3, $2
     FROM cash_transactions WHERE account_payment_id = $1 AND reversal_of_id IS NULL`,
    [paymentId, userId, `Estorno: ${reason}`],
  );
  return payment;
}
