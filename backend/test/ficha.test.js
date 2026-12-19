import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import 'dotenv/config';
import pg from 'pg';

const schema = `ficha_${Date.now()}`;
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
after(async () => { await pool.end(); await root.query(`DROP SCHEMA ${schema} CASCADE`); await root.end(); server.close(); });

let cookie;
const call = (path, body, method = body ? 'POST' : 'GET') => fetch(`http://localhost:${server.address().port}${path}`, {
  method, headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID(), ...(cookie && { cookie }) }, body: body && JSON.stringify(body),
});
const get = async (path) => (await call(path)).json();

test('ficha: venda avulsa, datas antigas, edição de linha e indicadores', async () => {
  await createUser({ name: 'A', email: 'a@t.local', password: 'senha-forte-1', role: 'ADMIN' });
  cookie = (await call('/auth/login', { email: 'a@t.local', password: 'senha-forte-1' })).headers.get('set-cookie').split(';')[0];
  const customer = await (await call('/customers', { full_name: 'C', cpf: '529.982.247-25' })).json();
  const { methods } = await get('/sales/options');
  const cash = methods[0].id;
  const drawer = async () => (await get('/cash')).balances[0].balance;
  await call('/cash/opening', { money_location: 'DRAWER', amount: '1000' });

  const created = await call(`/credit/customers/${customer.id}/sheets`, {
    description: 'Cooktop', sold_on: '2020-01-05', total: '1200', installments: 10, first_due_date: '2020-02-05',
    down: { amount: '100', payment_method_id: cash, paid_on: '2020-01-05' },
  });
  assert.equal(created.status, 201);
  const path = `/credit/customers/${customer.id}`;
  const sheet = async () => (await get(path)).sheets[0];
  let s = await sheet();
  assert.deepEqual([s.installments.length, s.installments[0].amount, s.remaining, s.paid_total], [10, '110.00', '1100.00', '100.00']);
  assert.equal(await drawer(), '1000.00'); // entrada anterior ao saldo inicial: só na ficha

  const old = await call(`${path}/payments`, { payment_method_id: cash, amount: '50', sale_id: s.id, paid_on: '2020-02-02' });
  assert.equal(old.status, 201);
  assert.equal(await drawer(), '1000.00');
  const [, line] = (await sheet()).lines;
  assert.equal(line.day, '2020-02-02');
  assert.equal((await call(`/credit/lines/${line.id}/edit`, { amount: '70', date: '2020-03-03' })).status, 201);
  s = await sheet();
  assert.deepEqual(s.lines.map((l) => [l.day, l.amount]), [['2020-01-05', '100.00'], ['2020-03-03', '70.00']]);

  const march = await get('/dashboard?from=2020-03-01&to=2020-03-31');
  assert.equal(march.received, '70.00'); // faturamento na data em que foi pago

  assert.equal((await call(`${path}/payments`, { payment_method_id: cash, amount: '30', sale_id: s.id })).status, 201);
  assert.equal(await drawer(), '1030.00');
  s = await sheet();
  assert.equal(s.remaining, '1000.00');
  assert.equal((await call(`/credit/sheets/${s.id}/plan`, { installments: 5, first_due_date: '2027-01-10' })).status, 422);
  assert.equal((await call(`/credit/sheets/${s.id}`, { description: 'Cooktop 4 bocas' }, 'PATCH')).status, 200);
  assert.equal((await sheet()).description, 'Cooktop 4 bocas');

  // score: parcela 1 paga em parte e atrasada, as outras vencidas sem pagamento
  let detail = await get(path);
  assert.deepEqual([detail.score.score, detail.score.band, detail.score.counted], [3, 'RISK', 10]);
  const [, nextInstallment] = detail.sheets[0].installments;
  const due = (installment, body) => call(`/credit/installments/${installment}/due`, body, 'PATCH');
  assert.equal((await due(nextInstallment.id, { due_date: '2020-12-01' })).status, 200);
  assert.equal((await get(path)).score.score, 2); // mudar o vencimento tira pontos
  const third = detail.sheets[0].installments[2];
  assert.equal((await due(third.id, { due_date: '2020-12-02', penalize: false })).status, 200);
  assert.equal((await get(path)).score.score, 2); // correção do empresário não penaliza
  assert.equal((await get('/credit/customers'))[0].score.score, 2);

  const year = await get('/dashboard?from=2020-01-01&to=2020-12-31');
  assert.deepEqual([year.receivable, year.scheduled], ['1000.00', '1100.00']); // o que falta receber das parcelas do período
  assert.deepEqual([year.ranking[0].full_name, year.ranking[0].score], ['C', 2]);

  const other = await call(`${path}/sheets`.replace(path, `/credit/customers/${customer.id}`), {
    description: 'Fogão', sold_on: '2020-04-01', total: '600', installments: 3, first_due_date: '2020-05-01',
  });
  const second = (await get(path)).sheets[1];
  assert.equal((await call(`/credit/sheets/${second.id}/plan`, { installments: 6, first_due_date: '2020-06-01', total: '900' })).status, 201);
  const refreshed = (await get(path)).sheets[1];
  assert.deepEqual([refreshed.installments.length, refreshed.installments[0].amount, refreshed.remaining], [6, '150.00', '900.00']);
  assert.equal(other.status, 201);
});
