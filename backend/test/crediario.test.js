import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import 'dotenv/config';
import pg from 'pg';

// roda num schema temporário, sem tocar nos dados de desenvolvimento
const schema = `crediario_${Date.now()}`;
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

test('crediário: parcelas, ordem de quitação, encargos, estorno e cancelamento', async () => {
  await createUser({ name: 'A', email: 'a@t.local', password: 'senha-forte-1', role: 'ADMIN' });
  cookie = (await call('/auth/login', { email: 'a@t.local', password: 'senha-forte-1' })).headers.get('set-cookie').split(';')[0];
  const customer = await (await call('/customers', { full_name: 'C', cpf: '529.982.247-25' })).json();
  const product = await (await call('/products', { name: 'P', cost_price: '10', sale_price: '110', initial_quantity: 5 })).json();
  const { methods } = await get('/sales/options');
  const items = [{ product_id: product.id, quantity: 1 }];
  const down = { payments: [{ payment_method_id: methods[0].id, amount: '10' }], plan: { installments: 3, due_date: '2020-01-15' } };

  const anonymous = await (await call('/sales', { items })).json();
  assert.equal((await call(`/sales/${anonymous.id}/confirm`, down)).status, 422);
  const sale = await (await call('/sales', { items, customer_id: customer.id })).json();
  assert.equal((await call(`/sales/${sale.id}/confirm`, down)).status, 201);
  const path = `/credit/customers/${customer.id}`;
  const open = async () => (await get(path)).installments;
  assert.deepEqual((await open()).map((i) => i.balance), ['33.33', '33.33', '33.34']);
  assert.equal((await get('/credit/customers'))[0].overdue, '100.00');

  const pay = { payment_method_id: methods[0].id, amount: '40' };
  const first = await (await call(`${path}/payments`, pay)).json();
  assert.deepEqual((await open()).map((i) => i.balance), ['26.66', '33.34']);
  const [summary] = (await get(path)).sheets;
  assert.deepEqual([summary.total_amount, summary.paid_total, summary.paid_month, summary.remaining], ['110.00', '50.00', '50.00', '60.00']);
  const [next] = await open();
  await call(`${path}/payments`, { ...pay, amount: '30', adjustments: [{ installment_id: next.id, interest: '2', fine: '1.34' }] });
  assert.deepEqual((await open()).map((i) => i.balance), ['33.34']);
  assert.equal((await call(`${path}/payments`, pay)).status, 422); // maior que o saldo

  const race = await Promise.all([1, 2].map(() => call(`${path}/payments`, { ...pay, amount: '20' })));
  assert.deepEqual(race.map((r) => r.status).sort(), [201, 422]);
  assert.equal((await call(`/credit/payments/${first.id}/reverse`, { reason: 'erro' })).status, 201);
  assert.equal((await call(`/sales/${sale.id}/cancel`, { reason: 'engano', reverse_payments: true })).status, 422);
  assert.equal((await call(`/sales/${sale.id}/cancel`, { reason: 'desistiu' })).status, 201);
  assert.equal((await open()).length, 0);
  // sem entrada: o valor todo vira crediário
  const none = await (await call('/sales', { items, customer_id: customer.id })).json();
  assert.equal((await call(`/sales/${none.id}/confirm`, { payments: [], plan: { installments: 2, due_date: '2027-01-10' } })).status, 201);
  assert.equal((await open()).length, 2);
  assert.equal((await get('/cash')).balances[0].balance, '60.00');
});
