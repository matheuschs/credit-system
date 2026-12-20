import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import 'dotenv/config';
import pg from 'pg';

// roda num schema temporário, sem tocar nos dados de desenvolvimento
const schema = `gastos_${Date.now()}`;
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

test('gastos: saída no caixa, repetição, cartão de crédito e estorno', async () => {
  await createUser({ name: 'A', email: 'a@t.local', password: 'senha-forte-1', role: 'ADMIN' });
  cookie = (await call('/auth/login', { email: 'a@t.local', password: 'senha-forte-1' })).headers.get('set-cookie').split(';')[0];
  const { categories, methods } = await get('/expenses/options');
  const category = categories.find((c) => c.classification === 'PERSONAL');
  const body = { description: 'Lanche', classification: 'PERSONAL', category_id: category.id, amount: '25,50', payment_method_id: methods[0].id, money_location: 'DRAWER' };
  const month = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }).slice(0, 7);
  const cash = async () => (await get('/cash')).balances[0].balance;

  const key = randomUUID();
  const created = await (await call('/expenses', body, key)).json();
  await call('/expenses', body, key);
  assert.equal(await cash(), '-25.50');
  const credit = methods.find((m) => m.code === 'CREDIT_CARD');
  assert.equal((await call('/expenses', { ...body, payment_method_id: credit.id })).status, 422);
  assert.equal((await call('/expenses', { ...body, classification: 'BUSINESS' })).status, 422);
  const range = `from=${new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })}&to=${new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })}`;
  assert.equal((await get(`/expenses?${range}`)).summary.total, '25.50');

  assert.equal((await call(`/expenses/${created.id}/reverse`, { reason: 'erro' })).status, 201);
  assert.equal((await call(`/expenses/${created.id}/reverse`, { reason: 'erro' })).status, 422);
  assert.equal(await cash(), '0.00');
  assert.equal((await get(`/expenses?${range}`)).summary.total, '0.00');

  const gasoline = categories.find((c) => c.name === 'Gasolina' && c.classification === 'BUSINESS');
  await call('/expenses', { ...body, description: 'Abastecimento', classification: 'BUSINESS', category_id: gasoline.id, amount: '40' });
  const day = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  assert.equal((await get(`/dashboard?from=${day}&to=${day}`)).gasoline, '40.00');
});
