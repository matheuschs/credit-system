import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import 'dotenv/config';
import pg from 'pg';

// schema isolado para não tocar nos dados de desenvolvimento
const schema = `seg_${Date.now()}`;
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
const base = `http://localhost:${server.address().port}`;
app.get('/__test_ip', (req, res) => res.json({ ip: req.ip }));

const ctx = {};
const call = (path, { cookie, body, method, headers } = {}) => fetch(base + path, {
  method: method ?? (body ? 'POST' : 'GET'),
  headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID(), ...(cookie && { cookie }), ...headers },
  body: body && JSON.stringify(body),
});
const json = async (res) => res.json();

before(async () => {
  const stamp = Date.now();
  ctx.adminEmail = `segadmin${stamp}@teste.local`;
  ctx.opEmail = `segop${stamp}@teste.local`;
  await createUser({ name: 'Admin', email: ctx.adminEmail, password: 'senha-forte-1', role: 'ADMIN' });
  await createUser({ name: 'Op', email: ctx.opEmail, password: 'senha-forte-1', role: 'OPERATOR' });
  ctx.admin = (await call('/auth/login', { body: { email: ctx.adminEmail, password: 'senha-forte-1' } })).headers.get('set-cookie').split(';')[0];
  ctx.op = (await call('/auth/login', { body: { email: ctx.opEmail, password: 'senha-forte-1' } })).headers.get('set-cookie').split(';')[0];

  ctx.customer = await json(await call('/customers', {
    cookie: ctx.admin,
    body: { full_name: 'Maria Segurança', cpf: '529.982.247-25', phone: '11999998888', street: 'Rua Um', street_number: '42', district: 'Centro', city: 'São Paulo' },
  }));
  ctx.product = await json(await call('/products', {
    cookie: ctx.admin,
    body: { code: `SEG${stamp}`, name: 'Produto Seg', cost_price: '10.00', sale_price: '50.00', initial_quantity: 10 },
  }));
  // dívida para /credit/customers listar o cliente
  const created = await call(`/credit/customers/${ctx.customer.id}/sheets`, {
    cookie: ctx.admin,
    body: { description: 'Ficha Seg', sold_on: '2026-10-01', total: '100.00', installments: 2, first_due_date: '2026-11-01' },
  });
  assert.equal(created.status, 201);
  const sheet = (await json(await call(`/credit/customers/${ctx.customer.id}`, { cookie: ctx.admin }))).sheets[0];
  ctx.installmentId = sheet.installments[0].id;

  // pagamento PENDING de cartão para testar amount=0
  const options = await json(await call('/sales/options', { cookie: ctx.admin }));
  const credit = options.methods.find((m) => /crédito/i.test(m.name));
  const draft = await json(await call('/sales', {
    cookie: ctx.admin,
    body: { customer_id: String(ctx.customer.id), discount: '0', items: [{ product_id: String(ctx.product.id), quantity: 1 }] },
  }));
  const confirm = await call(`/sales/${draft.id}/confirm`, {
    cookie: ctx.admin,
    body: { payments: [{ payment_method_id: credit.id, amount: '50.00' }] },
  });
  assert.equal(confirm.status, 201);
  ctx.pendingPaymentId = (await json(await call('/sales/receivables', { cookie: ctx.admin })))[0].id;
});

after(async () => {
  await pool.end();
  await root.query(`DROP SCHEMA ${schema} CASCADE`);
  await root.end();
  server.close();
});

test('A1: não confia em X-Forwarded-For por padrão', async () => {
  const res = await call('/__test_ip', { headers: { 'X-Forwarded-For': '1.2.3.4' } });
  const { ip } = await json(res);
  assert.notEqual(ip, '1.2.3.4');
  assert.notEqual(app.get('trust proxy'), 1);
});

test('A4: zod instalado sem o advisory de exaustão de memória (>= 4.6.7)', () => {
  const pkg = JSON.parse(readFileSync(new URL('../node_modules/zod/package.json', import.meta.url), 'utf8'));
  const [major, minor, patch] = pkg.version.split('.').map(Number);
  assert.ok(major > 4 || (major === 4 && (minor > 6 || (minor === 6 && patch >= 7))), `zod ${pkg.version} é vulnerável`);
});

test('M1: COOKIE_SECURE é true por padrão em produção', () => {
  const env = { ...process.env };
  delete env.COOKIE_SECURE;
  delete env.TRUST_PROXY;
  env.VERCEL = '1';
  env.NODE_ENV = 'production';
  const out = execFileSync(process.execPath, ['-e', "import('./src/config/env.js').then(m => console.log(m.env.COOKIE_SECURE))"], {
    cwd: new URL('..', import.meta.url).pathname, env, encoding: 'utf8',
  });
  assert.equal(out.trim(), 'true');
});

test('A2: dados pessoais são mascarados/ocultados de OPERATOR, mas preservados para ADMIN', async () => {
  const full = '52998224725';
  const c1 = (await json(await call('/customers', { cookie: ctx.op }))).rows[0];
  assert.notEqual(c1.cpf, full);
  assert.equal(c1.phone, undefined);
  assert.equal(c1.street, undefined);

  const c2 = (await json(await call('/sales/options', { cookie: ctx.op }))).customers.find((c) => c.id === ctx.customer.id);
  assert.notEqual(c2.cpf, full);

  const c3 = (await json(await call('/credit/customers', { cookie: ctx.op }))).find((c) => c.id === ctx.customer.id);
  assert.notEqual(c3.cpf, full);

  const c4 = (await json(await call(`/credit/customers/${ctx.customer.id}`, { cookie: ctx.op }))).customer;
  assert.notEqual(c4.cpf, full);
  assert.equal(c4.phone, undefined);
  assert.equal(c4.street, undefined);

  // ADMIN continua vendo o dado completo
  const adminList = (await json(await call('/customers', { cookie: ctx.admin }))).rows[0];
  assert.equal(adminList.cpf, full);
  assert.equal(adminList.phone, '11999998888');
});

test('M2: política de senha e limitador em /auth/password', async () => {
  const weak = await call('/users', {
    cookie: ctx.admin,
    body: { name: 'Fraco', email: `fraco${Date.now()}@teste.local`, password: '12345678', role: 'OPERATOR' },
  });
  assert.equal(weak.status, 400);

  const same = await call('/auth/password', {
    cookie: ctx.op,
    body: { current: 'senha-forte-1', next: 'senha-forte-1' },
  });
  assert.equal(same.status, 400);

  let last;
  for (let i = 0; i < 11; i += 1) {
    last = await call('/auth/password', {
      cookie: ctx.op,
      body: { current: 'errada', next: 'outra-senha-valida-2' },
    });
    if (i < 10) assert.equal(last.status, 422);
  }
  assert.equal(last.status, 429);
});

test('M3: erros 500 não vazam stack nem detail no log', async () => {
  const { errorMiddleware } = await import('../src/middlewares/error.middleware.js');
  const err = Object.assign(new Error('CPF 52998224725 inválido'), {
    code: '23514', constraint: 'cpf_check', detail: 'Key (cpf)=(52998224725) violates check', status: 500,
  });
  const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
  const original = console.error;
  const logs = [];
  console.error = (...args) => logs.push(args);
  try {
    errorMiddleware(err, { id: 'req-teste' }, res, () => {});
    assert.equal(res.code, 500);
    assert.equal(res.body.error, 'Erro interno');
    assert.ok(logs.length > 0);
    const entry = logs[0][0];
    assert.equal(typeof entry, 'object');
    assert.equal(entry.requestId, 'req-teste');
    assert.equal(entry.code, '23514');
    assert.equal(entry.stack, undefined);
    assert.equal(entry.detail, undefined);
    assert.equal(entry.message, undefined);
  } finally {
    console.error = original;
  }
});

test('M4: amount=0 é rejeitado no recebimento de pagamento', async () => {
  const res = await call(`/sales/payments/${ctx.pendingPaymentId}/receive`, {
    cookie: ctx.admin, body: { amount: 0 },
  });
  assert.equal(res.status, 400);
});

test('M5: alteração concorrente de vencimento não duplica o vencimento antigo', async () => {
  const dates = ['2026-12-01', '2026-12-05', '2026-12-10', '2026-12-15', '2026-12-20', '2026-12-25'];
  const results = await Promise.all(dates.map((due_date) => call(`/credit/installments/${ctx.installmentId}/due`, {
    cookie: ctx.admin, method: 'PATCH', body: { due_date, penalize: true },
  })));
  assert.ok(results.every((r) => r.status === 200));
  const { rows } = await pool.query(
    'SELECT count(*)::int AS total, count(DISTINCT old_due)::int AS distintos FROM due_date_changes WHERE installment_id = $1',
    [ctx.installmentId],
  );
  assert.equal(rows[0].total, rows[0].distintos, 'alterações concorrentes não podem registrar o mesmo vencimento antigo');
});

test('M7: respostas da API enviam Cache-Control: no-store', async () => {
  const res = await call('/auth/me', { cookie: ctx.admin });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const cfg = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8'));
  const apiHeader = (cfg.headers ?? []).find((h) => h.source === '/api/(.*)');
  assert.ok(apiHeader?.headers.some((h) => h.key === 'Cache-Control' && h.value === 'no-store'));
});
