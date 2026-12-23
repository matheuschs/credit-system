import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import 'dotenv/config';
import pg from 'pg';

// roda num schema temporário, sem tocar nos dados de desenvolvimento
const schema = `compras_${Date.now()}`;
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

test('compras: rascunho, confirmação, pagamento e cancelamento', async () => {
  await createUser({ name: 'A', email: 'a@t.local', password: 'senha-forte-1', role: 'ADMIN' });
  cookie = (await call('/auth/login', { email: 'a@t.local', password: 'senha-forte-1' })).headers.get('set-cookie').split(';')[0];
  const supplier = await (await call('/suppliers', { name: 'F' })).json();
  const product = await (await call('/products', { name: 'P', cost_price: '1', sale_price: '50' })).json();
  const { methods } = await get('/accounts/options');
  const stock = async () => (await get('/products')).rows[0].stock_quantity;
  const draft = async () => (await call('/purchases', { supplier_id: supplier.id, purchase_date: '2026-12-14', items: [{ product_id: product.id, quantity: 4, unit_cost: '25' }] })).json();

  const term = await draft();
  assert.equal(await stock(), 0);
  const plan = { mode: 'TERM', installments: 3, due_date: '2027-01-10' };
  assert.equal((await call(`/purchases/${term.id}/confirm`, plan)).status, 201);
  assert.equal((await call(`/purchases/${term.id}/confirm`, plan)).status, 422);
  assert.equal(await stock(), 4);
  const { rows: [grouped] } = await get('/accounts');
  assert.deepEqual([grouped.parts, grouped.description], [3, `Compra nº ${term.id}`]); // 3 parcelas, uma linha só
  assert.deepEqual((await get(`/accounts/series/${grouped.key}`)).map((a) => a.amount), ['33.33', '33.33', '33.34']);
  assert.equal((await call(`/purchases/${term.id}/cancel`, { reason: 'erro' })).status, 201);
  assert.equal(await stock(), 0);
  assert.equal((await get('/accounts')).rows.length, 0);

  const cash = await draft();
  assert.equal((await call(`/purchases/${cash.id}/confirm`, { mode: 'CASH', payment_method_id: methods[0].id, money_location: 'DRAWER' })).status, 201);
  assert.equal((await get('/cash')).balances[0].balance, '-100.00');
  assert.equal((await call(`/purchases/${cash.id}/cancel`, { reason: 'erro' })).status, 422);
  const [account] = (await get('/accounts?filter=paid')).rows;
  const [paid] = await get(`/accounts/${account.id}/payments`);
  await call(`/accounts/payments/${paid.id}/reverse`, { reason: 'erro' });
  // mercadoria já saiu do estoque: cancelamento bloqueado por inteiro
  await call('/stock/adjustments', { product_id: product.id, quantity_delta: -1, reason: 'saída' });
  assert.equal((await call(`/purchases/${cash.id}/cancel`, { reason: 'erro' })).status, 422);
  assert.equal((await get('/accounts')).rows.length, 1);
});
