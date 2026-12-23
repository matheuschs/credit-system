import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import 'dotenv/config';
import pg from 'pg';

// schema isolado para não tocar nos dados de desenvolvimento
const schema = `log_${Date.now()}`;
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
const ctx = {};

const call = (path, { cookie, body, method, headers } = {}) => fetch(base + path, {
  method: method ?? (body ? 'POST' : 'GET'),
  headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID(), ...(cookie && { cookie }), ...headers },
  body: body && JSON.stringify(body),
});
const json = async (res) => res.json();
const iso = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);

before(async () => {
  const stamp = Date.now();
  ctx.adminEmail = `logadmin${stamp}@teste.local`;
  ctx.opEmail = `logop${stamp}@teste.local`;
  await createUser({ name: 'Admin', email: ctx.adminEmail, password: 'senha-forte-1', role: 'ADMIN' });
  await createUser({ name: 'Op', email: ctx.opEmail, password: 'senha-forte-1', role: 'OPERATOR' });
  ctx.admin = (await call('/auth/login', { body: { email: ctx.adminEmail, password: 'senha-forte-1' } })).headers.get('set-cookie').split(';')[0];
  ctx.op = (await call('/auth/login', { body: { email: ctx.opEmail, password: 'senha-forte-1' } })).headers.get('set-cookie').split(';')[0];
  ctx.methods = (await json(await call('/sales/options', { cookie: ctx.admin }))).methods;
  ctx.cash = ctx.methods.find((m) => m.name === 'Dinheiro');
});

after(async () => {
  await pool.end();
  await root.query(`DROP SCHEMA ${schema} CASCADE`);
  await root.end();
  server.close();
});

let cpfSeq = 1;
const uniqueCpf = () => {
  const base = String(100000000 + cpfSeq++).padStart(9, '0');
  const digit = (value, n) => {
    const sum = [...value].reduce((acc, d, i) => acc + Number(d) * (n + 1 - i), 0);
    return ((sum * 10) % 11) % 10;
  };
  return base + digit(base, 9) + digit(base + digit(base, 9), 10);
};
const newCustomer = (n) => call('/customers', {
  cookie: ctx.admin,
  body: { full_name: n, cpf: uniqueCpf(), phone: '11999998888', city: 'São Paulo' },
});
const newProduct = (n) => call('/products', {
  cookie: ctx.admin,
  body: { code: n, name: n, cost_price: '10.00', sale_price: '50.00', initial_quantity: 10 },
});

test('1.1: penalidade de vencimento em parcela não avaliada não altera o score', async () => {
  const c = await json(await newCustomer('Score Cliente'));
  const created = await call(`/credit/customers/${c.id}/sheets`, {
    cookie: ctx.admin,
    body: { description: 'Score', sold_on: '2026-01-01', total: '200.00', installments: 2, first_due_date: '2026-01-10' },
  });
  assert.equal(created.status, 201);
  let data = await json(await call(`/credit/customers/${c.id}`, { cookie: ctx.admin }));
  const [a, b] = data.sheets[0].installments;
  assert.equal((await call(`/credit/customers/${c.id}/payments`, {
    cookie: ctx.admin,
    body: { payment_method_id: ctx.cash.id, amount: '100.00', paid_on: '2026-01-10', installment_ids: [a.id] },
  })).status, 201);
  for (const due_date of ['2027-02-10', '2027-03-10']) {
    assert.equal((await call(`/credit/installments/${b.id}/due`, {
      cookie: ctx.admin, method: 'PATCH', body: { due_date, penalize: true },
    })).status, 200);
  }
  data = await json(await call(`/credit/customers/${c.id}`, { cookie: ctx.admin }));
  assert.equal(data.score.score, 100, 'parcela futura não avaliada não deve penalizar o score atual');
});

test('1.2 e 4.1: cliente inativo na venda e produto inativo na compra são rejeitados', async () => {
  const c = await json(await newCustomer('Inativo Cliente'));
  const p = await json(await newProduct('INAT'));
  assert.equal((await call(`/customers/${c.id}`, { cookie: ctx.admin, method: 'PATCH', body: { active: false } })).status, 200);
  assert.equal((await call(`/products/${p.id}`, { cookie: ctx.admin, method: 'PATCH', body: { active: false } })).status, 200);
  const s = await call('/sales', {
    cookie: ctx.admin,
    body: { customer_id: String(c.id), discount: '0', items: [{ product_id: String(p.id), quantity: 1 }] },
  });
  assert.equal(s.status, 422);
  const sup = await json(await call('/suppliers', { cookie: ctx.admin, body: { name: 'Fornecedor Log' } }));
  const buy = await call('/purchases', {
    cookie: ctx.admin,
    body: { supplier_id: sup.id, purchase_date: iso(new Date()), items: [{ product_id: String(p.id), quantity: 1, unit_cost: '8.00' }] },
  });
  assert.equal(buy.status, 422);
});

test('1.3: editar linha preserva as parcelas escolhidas', async () => {
  const c = await json(await newCustomer('Editar Linha'));
  await call(`/credit/customers/${c.id}/sheets`, {
    cookie: ctx.admin,
    body: { description: 'Linha', sold_on: '2026-01-01', total: '200.00', installments: 2, first_due_date: '2026-02-10' },
  });
  let data = await json(await call(`/credit/customers/${c.id}`, { cookie: ctx.admin }));
  const [, b] = data.sheets[0].installments;
  const pay = await call(`/credit/customers/${c.id}/payments`, {
    cookie: ctx.admin,
    body: { payment_method_id: ctx.cash.id, amount: '50.00', paid_on: '2026-02-01', installment_ids: [b.id] },
  });
  assert.equal(pay.status, 201);
  data = await json(await call(`/credit/customers/${c.id}`, { cookie: ctx.admin }));
  const line = data.sheets[0].lines.find((l) => l.type === 'PAYMENT');
  const edit = await call(`/credit/lines/${line.id}/edit`, {
    cookie: ctx.admin, body: { amount: '60.00', date: '2026-02-02' },
  });
  assert.equal(edit.status, 201);
  data = await json(await call(`/credit/customers/${c.id}`, { cookie: ctx.admin }));
  const [na, nb] = data.sheets[0].installments;
  assert.equal(na.balance, '100.00', 'parcela A não deve ser quitada');
  assert.equal(nb.balance, '40.00', 'parcela B deve receber o pagamento editado');
});

test('1.4, 1.5 e 5.3: filtros no servidor, extras negativos e contagem exata', async () => {
  const p = await json(await newProduct('FILTRO'));
  const c = await json(await newCustomer('Filtro Cliente'));
  const sup = await json(await call('/suppliers', { cookie: ctx.admin, body: { name: 'Filtro Forn' } }));
  const today = iso(new Date());
  const sale = await json(await call('/sales', {
    cookie: ctx.admin,
    body: { customer_id: String(c.id), discount: '0', items: [{ product_id: String(p.id), quantity: 1 }] },
  }));
  await call(`/sales/${sale.id}/confirm`, { cookie: ctx.admin, body: { payments: [{ payment_method_id: ctx.cash.id, amount: '50.00' }] } });
  await pool.query("UPDATE sales SET sold_at = '2020-01-01T12:00:00Z' WHERE id = $1", [sale.id]);
  const buy = await json(await call('/purchases', {
    cookie: ctx.admin,
    body: { supplier_id: sup.id, purchase_date: today, items: [{ product_id: String(p.id), quantity: 1, unit_cost: '10.00' }] },
  }));
  await call(`/purchases/${buy.id}/confirm`, { cookie: ctx.admin, body: { mode: 'CASH', payment_method_id: ctx.cash.id, money_location: 'DRAWER' } });
  await pool.query("UPDATE purchases SET purchase_date = '2020-01-01' WHERE id = $1", [buy.id]);
  await call('/cash/opening', { cookie: ctx.admin, body: { money_location: 'DRAWER', amount: '100.00' } });
  await pool.query('ALTER TABLE cash_transactions DISABLE TRIGGER cash_immutable');
  await pool.query("UPDATE cash_transactions SET occurred_at = '2020-01-01T12:00:00Z' WHERE source_type = 'OPENING'");

  const salesOld = await json(await call('/sales?from=2020-01-01&to=2020-01-01', { cookie: ctx.admin }));
  assert.equal(salesOld.rows.length, 1);
  assert.equal(salesOld.count, 1);
  assert.equal(salesOld.page_size, 10);
  assert.equal((await json(await call(`/sales?from=${today}&to=${today}`, { cookie: ctx.admin }))).count, 0);

  const buysOld = await json(await call('/purchases?from=2020-01-01&to=2020-01-01', { cookie: ctx.admin }));
  assert.equal(buysOld.rows.length, 1);
  assert.equal((await json(await call(`/purchases?from=${today}&to=${today}`, { cookie: ctx.admin }))).count, 0);

  const cashOld = await json(await call('/cash?from=2020-01-01&to=2020-01-01', { cookie: ctx.admin }));
  assert.equal(cashOld.history.length, 1);
  assert.equal(cashOld.count, 1);
  const cashToday = await json(await call(`/cash?from=${today}&to=${today}`, { cookie: ctx.admin }));
  assert.ok(cashToday.count >= 2);
  assert.ok(cashToday.history.every((t) => t.source_type !== 'OPENING'));

  const list = await json(await call('/customers', { cookie: ctx.admin }));
  assert.ok(Array.isArray(list.rows));
  assert.ok(typeof list.count === 'number');
  assert.equal(list.page_size, 50);

  // extras negativo quando há desconto
  const sheet = await call(`/credit/customers/${c.id}/sheets`, {
    cookie: ctx.admin,
    body: { description: 'Desc', sold_on: '2026-01-01', total: '100.00', installments: 1, first_due_date: '2026-02-01' },
  });
  assert.equal(sheet.status, 201);
  const detail = await json(await call(`/credit/customers/${c.id}`, { cookie: ctx.admin }));
  const instId = detail.sheets[0].installments[0].id;
  const rec = await call(`/credit/customers/${c.id}/payments`, {
    cookie: ctx.admin,
    body: { payment_method_id: ctx.cash.id, amount: '90.00', paid_on: '2026-01-15', adjustments: [{ installment_id: instId, discount: '10.00' }] },
  });
  assert.equal(rec.status, 201);
  const after = await json(await call(`/credit/customers/${c.id}`, { cookie: ctx.admin }));
  assert.equal(Number(after.sheets[0].lines.find((l) => l.type === 'PAYMENT').extras), -10);
});

test('2.1 e 2.2: idempotência canônica e sem expiração de 7 dias', async () => {
  const key = randomUUID();
  const first = await call('/cash/opening', {
    cookie: ctx.admin, headers: { 'Idempotency-Key': key },
    body: { money_location: 'BANK', amount: '250.00' },
  });
  assert.equal(first.status, 201);
  const second = await fetch(base + '/cash/opening', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', cookie: ctx.admin, 'Idempotency-Key': key },
    body: JSON.stringify({ amount: '250.00', money_location: 'BANK' }),
  });
  assert.equal(second.status, 201, 'mesmo payload com ordem de chaves diferente deve usar a resposta cacheada');
  assert.equal((await json(second)).id, (await json(first)).id);
  const src = readFileSync(new URL('../src/utils/idempotency.js', import.meta.url), 'utf8');
  assert.ok(!src.includes('DELETE FROM idempotency_keys'), 'não pode apagar chaves após 7 dias e permitir replay');
});

test('2.4: estorno manual concorrente responde 422 (não 409)', async () => {
  const entry = await json(await call('/cash/manual', {
    cookie: ctx.admin, body: { direction: 'IN', amount: '20.00', money_location: 'DRAWER', payment_method_id: ctx.cash.id, description: 'Entrada manual' },
  }));
  const [r1, r2] = await Promise.all([
    call(`/cash/${entry.id}/reverse`, { cookie: ctx.admin, body: { reason: 'erro 1' } }),
    call(`/cash/${entry.id}/reverse`, { cookie: ctx.admin, body: { reason: 'erro 2' } }),
  ]);
  const statuses = [r1.status, r2.status].sort();
  assert.deepEqual(statuses, [201, 422]);
});

test('5.1: OPERATOR pode editar cliente sem enviar CPF completo', async () => {
  const c = await json(await newCustomer('Operador Edita'));
  const masked = (await json(await call('/customers', { cookie: ctx.op }))).rows.find((r) => r.id === c.id).cpf;
  assert.notEqual(masked, '52998224725');
  const res = await call(`/customers/${c.id}`, {
    cookie: ctx.op, method: 'PATCH',
    body: { full_name: 'Nome Novo', cpf: masked, phone: '11988887777' },
  });
  assert.equal(res.status, 200, 'CPF mascarado devolvido pelo backend não pode causar 422');
  assert.equal((await json(res)).full_name, 'Nome Novo');
});

test('5.3: paginação de cadastros informa contagem exata', async () => {
  const before = (await json(await call('/customers', { cookie: ctx.admin }))).count;
  for (let i = 0; i < 51; i += 1) {
    const res = await call('/customers', { cookie: ctx.admin, body: { full_name: `C ${i}`, cpf: uniqueCpf() } });
    assert.equal(res.status, 201);
  }
  const p1 = await json(await call('/customers?page=1', { cookie: ctx.admin }));
  assert.equal(p1.rows.length, 50);
  assert.equal(p1.count, before + 51);
  const p2 = await json(await call('/customers?page=2', { cookie: ctx.admin }));
  assert.equal(p2.rows.length, p1.count - 50);
});

test('5.4 e 5.5: formulários e mensagens de erro são limpos', () => {
  const login = readFileSync(new URL('../../frontend/src/pages/Login/Login.jsx', import.meta.url), 'utf8');
  assert.ok(login.includes("setError('')"), 'login deve limpar erro ao reenviar');
  const sheet = readFileSync(new URL('../../frontend/src/pages/Credit/Sheet.jsx', import.meta.url), 'utf8');
  assert.ok(sheet.includes('e.target.reset()'), 'formulário de nova ficha deve limpar após sucesso');
  const send = readFileSync(new URL('../../frontend/src/hooks/useSend.js', import.meta.url), 'utf8');
  assert.ok(send.includes('try { await onDone()'), 'falha no recarregamento não pode anular uma escrita bem-sucedida');
});
