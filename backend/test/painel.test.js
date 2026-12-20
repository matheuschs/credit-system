import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import 'dotenv/config';
import pg from 'pg';

// roda num schema temporário, sem tocar nos dados de desenvolvimento
const schema = `painel_${Date.now()}`;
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

test('painel: faturamento, recebido, gastos sem duplicar e estoque baixo', async () => {
  await createUser({ name: 'A', email: 'a@t.local', password: 'senha-forte-1', role: 'ADMIN' });
  cookie = (await call('/auth/login', { email: 'a@t.local', password: 'senha-forte-1' })).headers.get('set-cookie').split(';')[0];
  const product = await (await call('/products', { name: 'P', cost_price: '10', sale_price: '100', initial_quantity: 5 })).json();
  const { methods } = await get('/sales/options');
  const sell = async () => {
    const sale = await (await call('/sales', { items: [{ product_id: product.id, quantity: 1 }] })).json();
    await call(`/sales/${sale.id}/confirm`, { payments: [{ payment_method_id: methods[0].id, amount: '100' }] });
    return sale;
  };
  await sell();
  await call(`/sales/${(await sell()).id}/cancel`, { reason: 'desistiu' });

  const { categories } = await get('/accounts/options');
  const category = categories.find((c) => c.classification === 'BUSINESS' && c.name === 'Energia');
  await call('/accounts', { description: 'Luz', classification: 'BUSINESS', category_id: category.id, amount: '30', due_date: '2020-01-01' });
  const [account] = (await get('/accounts')).rows;
  await call(`/accounts/${account.id}/payments`, { amount: '20', payment_method_id: methods[0].id, money_location: 'DRAWER' });

  const day = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  const data = await get(`/dashboard?from=${day}&to=${day}`);
  assert.equal(data.revenue, '100.00');
  assert.equal(data.received, '200.00');
  assert.equal(data.cash_balance, '180.00');
  assert.equal(data.accounts.overdue, '10.00');
  assert.deepEqual(data.spending, [{ kind: 'ACCOUNT', classification: 'BUSINESS', total: '20.00' }]);
  assert.equal(data.low_stock[0].stock_quantity, 3);
  assert.deepEqual([data.prev_received, data.prev_expenses, data.credit.overdue_count], ['0.00', '0.00', 0]);
  assert.deepEqual([data.gasoline, data.receivable, data.scheduled, data.ranking.length], ['0.00', '0.00', '0.00', 0]);
  const series = await get('/dashboard/series?months=3');
  assert.equal(series.length, 3);
  assert.deepEqual([series[2].received, series[2].accounts, series[0].received], ['200.00', '20.00', '0.00']);
});
