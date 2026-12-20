import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import 'dotenv/config';
import pg from 'pg';

// roda num schema temporário, sem tocar nos dados de desenvolvimento
const schema = `teste_${Date.now()}`;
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

test('caixa e contas', async () => {
  await createUser({ name: 'A', email: 'a@t.local', password: 'senha-forte-1', role: 'ADMIN' });
  cookie = (await call('/auth/login', { email: 'a@t.local', password: 'senha-forte-1' })).headers.get('set-cookie').split(';')[0];
  const opening = { money_location: 'DRAWER', amount: '1000' };
  assert.equal((await call('/cash/opening', opening)).status, 201);
  assert.equal((await call('/cash/opening', opening)).status, 409);

  const { categories, methods } = await get('/accounts/options');
  const category = categories.find((c) => c.classification === 'BUSINESS');
  await call('/accounts', { description: 'Financiamento', classification: 'BUSINESS', category_id: category.id, amount: '100', due_date: '2027-01-31', installments: 3 });
  const { rows: [group] } = await get("/accounts");
  assert.equal(group.parts, 3);
  const accounts = await get(`/accounts/series/${group.key}`);
  assert.deepEqual(accounts.map((a) => a.due_date), ['2027-01-31', '2027-02-28', '2027-03-31']);

  const path = `/accounts/${accounts[0].id}/payments`;
  const pay = { amount: '60', payment_method_id: methods[0].id, money_location: 'DRAWER' };
  const key = randomUUID();
  const first = await (await call(path, pay, key)).json();
  assert.equal((await (await call(path, pay, key)).json()).id, first.id); // repetido não paga de novo
  const race = await Promise.all([call(path, { ...pay, amount: '40' }), call(path, { ...pay, amount: '40' })]);
  assert.deepEqual(race.map((r) => r.status).sort(), [201, 422]);
  assert.equal((await get('/cash')).balances[0].balance, '900.00');

  assert.equal((await call(`/accounts/payments/${first.id}/reverse`, { reason: 'erro' })).status, 201);
  assert.equal((await get('/cash')).balances[0].balance, '960.00');
  assert.equal((await get('/accounts')).rows[0].balance, '60.00');
  assert.equal((await get('/accounts/summary')).open, '260.00');
});
