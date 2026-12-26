import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import 'dotenv/config';
import express from 'express';
import pg from 'pg';

const schema = `imp_${Date.now()}`;
const root = new pg.Client({ connectionString: process.env.DATABASE_URL });
await root.connect();
await root.query(`CREATE SCHEMA ${schema}`);
const url = new URL(process.env.DATABASE_URL);
url.searchParams.set('options', `-c search_path=${schema}`);
process.env.DATABASE_URL = url.href;
execFileSync(process.execPath, ['src/database/migrate.js'], { env: process.env });
const { createUser } = await import('../src/modules/users/users.service.js');
const { pool } = await import('../src/config/database.js');

// saída esperada do modelo de visão para a foto de exemplo
const FIXTURE = {
  customer: {
    full_name: 'Ingndy Morais de Faitas', cpf: '624.963.073-22', phone: '(11) 88992-0917',
    street: 'Ernestina Subrinho', street_number: '136 A', district: 'Timbuke', city: 'Jua',
  },
  sheet: {
    description: 'Cooktop Mondial 4 Bocas Gás', total: '1.200,00', installments: 10,
    sold_on: '2026-07-29', first_due_date: '2026-08-30',
  },
  payments: [
    { day_month: '30,8', amount: '100', balance: '1.100' },
    { day_month: '30,9', amount: '100', balance: '1.000' },
    { day_month: '2,11', amount: '50', balance: '950' },
  ],
  due_markers: ['5,11', '6,12', '10,12'],
  needs_review: ['Nome manuscrito com grafia incerta'],
};

const { normalize, importFicha } = await import('../src/modules/credit/import.service.js');
const { createImportRouter } = await import('../src/modules/credit/import.routes.js');
const { authRoutes } = await import('../src/modules/auth/auth.routes.js');
const { errorMiddleware } = await import('../src/middlewares/error.middleware.js');

const app = express();
app.use(express.json({ limit: '4mb' }));
app.use('/auth', authRoutes);
app.use(createImportRouter(async () => FIXTURE));
app.use(errorMiddleware);
const server = app.listen(0);
const base = `http://localhost:${server.address().port}`;
const ctx = {};

const call = (path, { cookie, body, method, headers } = {}) => fetch(base + path, {
  method: method ?? (body ? 'POST' : 'GET'),
  headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID(), ...(cookie && { cookie }), ...headers },
  body: body && JSON.stringify(body),
});
const json = async (res) => res.json();

before(async () => {
  const stamp = Date.now();
  ctx.adminEmail = `impadmin${stamp}@teste.local`;
  ctx.opEmail = `impop${stamp}@teste.local`;
  await createUser({ name: 'Admin', email: ctx.adminEmail, password: 'senha-forte-1', role: 'ADMIN' });
  await createUser({ name: 'Op', email: ctx.opEmail, password: 'senha-forte-1', role: 'OPERATOR' });
  ctx.admin = (await call('/auth/login', { ...bodyOf({ email: ctx.adminEmail, password: 'senha-forte-1' }) })).headers.get('set-cookie').split(';')[0];
  ctx.op = (await call('/auth/login', { ...bodyOf({ email: ctx.opEmail, password: 'senha-forte-1' }) })).headers.get('set-cookie').split(';')[0];
});
function bodyOf(body) { return { method: 'POST', body }; }

after(async () => {
  await pool.end();
  await root.query(`DROP SCHEMA ${schema} CASCADE`);
  await root.end();
  server.close();
});

test('normaliza a ficha: CPF, parcelas, pagamentos e datas sem valor', () => {
  const n = normalize(FIXTURE);
  assert.deepEqual(n.errors, []);
  assert.equal(n.customer.cpf, '62496307322');
  assert.equal(n.sheet.total_cents, 120000);
  assert.equal(n.sheet.installments, 10);
  assert.equal(n.sheet.installments, 10);
  assert.equal(n.payments.length, 3);
  assert.equal(n.payments[0].date, '2026-08-30');
  assert.equal(n.payments[0].amount_cents, 10000);
  assert.equal(n.payments[2].date, '2026-11-02');
  assert.equal(n.payments[2].amount_cents, 5000);
  assert.deepEqual(n.due_markers, ['5,11', '6,12', '10,12']);
  assert.ok(n.warnings.some((w) => w.includes('grafia')));
});

test('importa cliente novo + ficha + histórico sem tocar no caixa', async () => {
  const res = await importFicha(pool, FIXTURE, { id: 1, role: 'ADMIN' });
  assert.equal(res.created_customer, true);
  assert.equal(res.payments, 3);
  const { rows: [c] } = await pool.query("SELECT * FROM customers WHERE cpf = '62496307322'");
  assert.ok(c);
  assert.equal(c.full_name, 'Ingndy Morais de Faitas');
  const { rows: [bal] } = await pool.query("SELECT sum(balance)::numeric(12,2) AS b FROM v_installment_balances WHERE sale_id = $1 AND status = 'ACTIVE'", [res.sale_id]);
  assert.equal(bal.b, '950.00'); // 10x120 - (100+100+50)
  const { rows: [cnt] } = await pool.query('SELECT count(*)::int AS n FROM installments WHERE sale_id = $1', [res.sale_id]);
  assert.equal(cnt.n, 10);
  const { rows: [cash] } = await pool.query('SELECT count(*)::int AS n FROM cash_transactions');
  assert.equal(cash.n, 0, 'pagamentos retroativos não entram no caixa');
});

test('não duplica cliente já cadastrado', async () => {
  const res = await importFicha(pool, FIXTURE, { id: 1, role: 'ADMIN' });
  assert.equal(res.created_customer, false);
  const { rows } = await pool.query("SELECT id FROM customers WHERE cpf = '62496307322'");
  assert.equal(rows.length, 1);
  assert.equal(res.customer_id, rows[0].id);
});

test('rejeita CPF inválido e saldo que não confere', async () => {
  const badCpf = normalize({ ...FIXTURE, customer: { ...FIXTURE.customer, cpf: '111.111.111-11' } });
  assert.ok(badCpf.errors.some((e) => /CPF/i.test(e)));
  const badBalance = normalize({ ...FIXTURE, payments: [{ day_month: '30,8', amount: '100', balance: '999' }] });
  assert.ok(badBalance.errors.some((e) => /saldo/i.test(e)));
  await assert.rejects(() => importFicha(pool, { ...FIXTURE, customer: { ...FIXTURE.customer, cpf: '111.111.111-11' } }, { id: 1, role: 'ADMIN' }));
});

test('divergência de total/parcelas e primeiro vencimento ausente são avisos, não bloqueio', () => {
  const n = normalize({
    ...FIXTURE,
    sheet: { ...FIXTURE.sheet, total: '1.300,00', first_due_date: null, parcel_amount: '120,00' },
    payments: FIXTURE.payments.map(({ day_month, amount }) => ({ day_month, amount })),
  });
  assert.deepEqual(n.errors, []);
  assert.ok(n.warnings.some((w) => /Total/i.test(w)));
  assert.ok(n.warnings.some((w) => /Primeiro vencimento inferido/i.test(w)));
  assert.equal(n.sheet.first_due_date, '2026-08-30');
});

test('endpoint /analyze exige ADMIN e /import é idempotente', async () => {
  const img = { data: Buffer.from('x'.repeat(300)).toString('base64'), mime: 'image/jpeg' };
  assert.equal((await call('/analyze', { cookie: ctx.op, body: img })).status, 403);
  const analyzed = await call('/analyze', { cookie: ctx.admin, body: img });
  assert.equal(analyzed.status, 200);
  const parsed = await json(analyzed);
  assert.equal(parsed.customer.cpf, '62496307322');

  const key = randomUUID();
  const body = JSON.stringify(FIXTURE);
  const first = await fetch(base + '/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', cookie: ctx.admin, 'Idempotency-Key': key },
    body,
  });
  const second = await fetch(base + '/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', cookie: ctx.admin, 'Idempotency-Key': key },
    body,
  });
  assert.equal(first.status, 201);
  assert.equal(second.status, 201);
  assert.equal((await json(first)).sale_id, (await json(second)).sale_id);
});
