import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import 'dotenv/config';
import pg from 'pg';

// roda num schema temporário, sem tocar nos dados de desenvolvimento
const schema = `vendas_${Date.now()}`;
const root = new pg.Client({ connectionString: process.env.DATABASE_URL });
await root.connect();
await root.query(`CREATE SCHEMA ${schema}`);
const url = new URL(process.env.DATABASE_URL);
url.searchParams.set('options', `-c search_path=${schema}`);
process.env.DATABASE_URL = url.href;
execFileSync(process.execPath, ['src/database/migrate.js'], { env: process.env });
const { app } = await import('../src/app.js');
const { pool } = await import('../src/config/database.js');
const { createUser } = await import('../src/modules/users/users.service.js');
const server = app.listen(0);
after(async () => {
  await pool.end();
  await root.query(`DROP SCHEMA ${schema} CASCADE`);
  await root.end();
  server.close();
});

let cookie;
const call = (path, body, key = randomUUID()) => fetch(`http://localhost:${server.address().port}${path}`, {
  method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key, ...(cookie && { cookie }) },
  body: body && JSON.stringify(body),
});
const get = async (path) => (await call(path)).json();

test('vendas: desconto, formas de pagamento, cartão a receber e cancelamento', async () => {
  const signIn = async (email, role) => {
    await createUser({ name: role, email, password: 'senha-forte-1', role });
    cookie = undefined;
    return (await call('/auth/login', { email, password: 'senha-forte-1' })).headers.get('set-cookie').split(';')[0];
  };
  const operator = await signIn('o@t.local', 'OPERATOR');
  const admin = await signIn('a@t.local', 'ADMIN');
  cookie = admin;
  const product = await (await call('/products', { name: 'P', cost_price: '10', sale_price: '50', initial_quantity: 5 })).json();
  const { methods } = await get('/sales/options');
  const [cash, , debit] = methods;
  const stock = async () => (await get('/products')).rows[0].stock_quantity;
  const drawer = async () => (await get('/cash')).balances[0].balance;
  const body = { items: [{ product_id: product.id, quantity: 2 }], discount: '10' };

  cookie = operator;
  assert.equal((await call('/sales', body)).status, 403);
  const sale = await (await call('/sales', { ...body, discount: '0' })).json();
  cookie = admin;
  await call(`/sales/${sale.id}`, body);
  const path = `/sales/${sale.id}/confirm`;
  assert.equal((await call(path, { payments: [{ payment_method_id: cash.id, amount: '50' }] })).status, 422);
  assert.equal(await stock(), 5);
  const payments = [{ payment_method_id: cash.id, amount: '50' }, { payment_method_id: debit.id, amount: '40' }];
  assert.equal((await call(path, { payments })).status, 201);
  assert.equal(await stock(), 3);
  assert.equal(await drawer(), '50.00');
  const [pending] = await get('/sales/receivables');
  await call(`/sales/payments/${pending.id}/receive`, { amount: '39' });
  assert.equal((await get('/cash')).balances.find((b) => b.money_location === 'BANK').balance, '39.00');

  cookie = operator;
  assert.equal((await call(`/sales/${sale.id}/cancel`, { reason: 'x' })).status, 403);
  cookie = admin;
  assert.equal((await call(`/sales/${sale.id}/cancel`, { reason: 'engano', return_stock: true, reverse_payments: true })).status, 201);
  assert.equal(await stock(), 5);
  assert.equal(await drawer(), '0.00');

  // sem estoque: a venda passa e o saldo fica negativo, mas ajuste não aprofunda o negativo
  const empty = await (await call('/products', { name: 'Q', cost_price: '1', sale_price: '5' })).json();
  const blind = await (await call('/sales', { items: [{ product_id: empty.id, quantity: 2 }] })).json();
  assert.equal((await call(`/sales/${blind.id}/confirm`, { payments: [{ payment_method_id: cash.id, amount: '10' }] })).status, 201);
  assert.equal((await get('/products?q=Q')).rows[0].stock_quantity, -2);
  assert.equal((await call('/stock/adjustments', { product_id: empty.id, quantity_delta: -1, reason: 'x' })).status, 422);
  assert.equal((await call('/stock/adjustments', { product_id: empty.id, quantity_delta: 5, reason: 'chegou' })).status, 201);

  // cliente desistiu: nada é devolvido
  const other = await (await call('/sales', { items: body.items })).json();
  await call(`/sales/${other.id}/confirm`, { payments: [{ payment_method_id: cash.id, amount: '100' }] });
  await call(`/sales/${other.id}/cancel`, { reason: 'desistiu' });
  assert.equal(await drawer(), "110.00");
});
