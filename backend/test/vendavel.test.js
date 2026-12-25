import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import 'dotenv/config';
import pg from 'pg';

const schema = `vend_${Date.now()}`;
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
const rootDir = new URL('../../', import.meta.url).pathname;
const ctx = {};

const call = (path, { cookie, body, method, headers } = {}) => fetch(base + path, {
  method: method ?? (body ? 'POST' : 'GET'),
  headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID(), ...(cookie && { cookie }), ...headers },
  body: body && JSON.stringify(body),
});
const json = async (res) => res.json();

before(async () => {
  const stamp = Date.now();
  ctx.adminEmail = `vendadmin${stamp}@teste.local`;
  ctx.opEmail = `vendop${stamp}@teste.local`;
  await createUser({ name: 'Admin', email: ctx.adminEmail, password: 'senha-forte-1', role: 'ADMIN' });
  await createUser({ name: 'Op', email: ctx.opEmail, password: 'senha-forte-1', role: 'OPERATOR' });
  ctx.admin = (await call('/auth/login', { body: { email: ctx.adminEmail, password: 'senha-forte-1' } })).headers.get('set-cookie').split(';')[0];
  ctx.op = (await call('/auth/login', { body: { email: ctx.opEmail, password: 'senha-forte-1' } })).headers.get('set-cookie').split(';')[0];
  ctx.customer = await json(await call('/customers', { cookie: ctx.admin, body: { full_name: 'Cliente V', cpf: '529.982.247-25' } }));
  ctx.product = await json(await call('/products', {
    cookie: ctx.admin, body: { code: 'V1', name: 'Prod V', cost_price: '10.00', sale_price: '100.00', initial_quantity: 5 },
  }));
  ctx.methods = (await json(await call('/sales/options', { cookie: ctx.admin }))).methods;
});

after(async () => {
  await pool.end();
  await root.query(`DROP SCHEMA ${schema} CASCADE`);
  await root.end();
  server.close();
});

test('A3: OPERATOR não assume rascunho nem usa desconto de ADMIN', async () => {
  const own = await call('/sales', {
    cookie: ctx.op,
    body: { discount: '10.00', items: [{ product_id: String(ctx.product.id), quantity: 1 }] },
  });
  assert.equal(own.status, 403);

  const draft = await json(await call('/sales', {
    cookie: ctx.admin,
    body: { customer_id: String(ctx.customer.id), discount: '10.00', items: [{ product_id: String(ctx.product.id), quantity: 1 }] },
  }));
  const hijack = await call(`/sales/${draft.id}`, {
    cookie: ctx.op,
    body: { customer_id: String(ctx.customer.id), discount: '10.00', items: [{ product_id: String(ctx.product.id), quantity: 2 }] },
  });
  assert.ok([403, 422].includes(hijack.status), 'OPERATOR não pode editar rascunho de outro usuário');
  const confirm = await call(`/sales/${draft.id}/confirm`, {
    cookie: ctx.op, body: { payments: [{ payment_method_id: ctx.methods[0].id, amount: '90.00' }] },
  });
  assert.ok([403, 422].includes(confirm.status), 'OPERATOR não pode confirmar rascunho de outro usuário');
});

test('B2: notas de fornecedor só aparecem para ADMIN', async () => {
  const sup = await json(await call('/suppliers', {
    cookie: ctx.admin, body: { name: 'Forn', notes: 'Preço secreto do fornecedor' },
  }));
  assert.equal(sup.notes, 'Preço secreto do fornecedor');
  const list = await json(await call('/suppliers', { cookie: ctx.op }));
  assert.equal(list.rows.find((s) => s.id === sup.id).notes, undefined);
});

test('B3: trocar e-mail revoga a sessão atual', async () => {
  const id = (await json(await call('/auth/me', { cookie: ctx.op }))).id;
  const res = await call(`/users/${id}`, {
    cookie: ctx.admin, method: 'PATCH', body: { email: `novo${Date.now()}@teste.local` },
  });
  assert.equal(res.status, 200);
  assert.equal((await call('/auth/me', { cookie: ctx.op })).status, 401);
});

test('B6: origem externa é rejeitada em requisições de escrita', async () => {
  const foreign = await call('/sales', {
    cookie: ctx.admin, headers: { Origin: 'https://atacante.example' },
    body: { discount: '0', items: [{ product_id: String(ctx.product.id), quantity: 1 }] },
  });
  assert.equal(foreign.status, 403);
  const same = await call('/sales', {
    cookie: ctx.admin, headers: { Origin: base },
    body: { discount: '0', items: [{ product_id: String(ctx.product.id), quantity: 1 }] },
  });
  assert.equal(same.status, 201);
});

test('B6: preview da Vercel atrás de proxy é permitida, origem estranha não', async () => {
  const { env } = await import('../src/config/env.js');
  const prev = env.TRUST_PROXY;
  env.TRUST_PROXY = true;
  try {
    const host = 'credario-khsjj5uhd-elo-f4d1.vercel.app';
    const ok = await call('/sales', {
      cookie: ctx.admin,
      headers: { Origin: `https://${host}`, 'x-vercel-forwarded-host': host, 'x-forwarded-proto': 'https' },
      body: { discount: '0', items: [{ product_id: String(ctx.product.id), quantity: 1 }] },
    });
    assert.equal(ok.status, 201, 'preview legitima atrás do proxy Vercel deve funcionar');
    const bad = await call('/sales', {
      cookie: ctx.admin,
      headers: { Origin: 'https://atacante.example', 'x-vercel-forwarded-host': host, 'x-forwarded-proto': 'https' },
      body: { discount: '0', items: [{ product_id: String(ctx.product.id), quantity: 1 }] },
    });
    assert.equal(bad.status, 403);
  } finally {
    env.TRUST_PROXY = prev;
  }
});

test('B1, B4, B7, B10, B15: identificadores, cookie __Host-, CSP, ignore e scripts', () => {
  const crud = readFileSync(new URL('../src/utils/crud.js', import.meta.url), 'utf8');
  assert.match(crud, /IDENT|escapeIdentifier|\[a-z_\]/, 'crud deve validar identificadores SQL');
  const middleware = readFileSync(new URL('../src/middlewares/auth.middleware.js', import.meta.url), 'utf8');
  const controller = readFileSync(new URL('../src/modules/auth/auth.controller.js', import.meta.url), 'utf8');
  assert.ok(middleware.includes('__Host-session') || controller.includes('__Host-session'));
  assert.ok(controller.includes("path: '/'"));
  const cfg = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8'));
  const csp = cfg.headers.find((h) => h.source === '/(.*)').headers.find((h) => h.key === 'Content-Security-Policy').value;
  assert.ok(!/https:(?!\/\/)/.test(csp), 'CSP não pode permitir https: genérico');
  for (const f of ['.env.production', 'teste.dump']) {
    assert.equal(execFileSync('git', ['check-ignore', f], { cwd: rootDir, encoding: 'utf8' }).trim(), f);
  }
  for (const f of ['scripts/backup.sh', 'scripts/restore.sh']) {
    assert.ok(!readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8').includes('. backend/.env'));
  }
});

test('P0/P1: pacote self-hosted e documentação de entrega', () => {
  for (const f of ['docker-compose.yml', 'README-INSTALACAO.md', 'EULA.md', 'backend/.env.example']) {
    assert.ok(existsSync(new URL(`../../${f}`, import.meta.url)), `falta ${f}`);
  }
  const example = readFileSync(new URL('../../backend/.env.example', import.meta.url), 'utf8');
  assert.ok(example.includes('TRUST_PROXY'));
  assert.ok(example.includes('ADMIN_PASSWORD'));
});
