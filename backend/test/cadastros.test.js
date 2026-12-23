import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { app } from '../src/app.js';
import { pool } from '../src/config/database.js';
import { createUser } from '../src/modules/users/users.service.js';

const server = app.listen(0);
const stamp = Date.now();
const users = [];
let productId;
after(async () => {
  // o histórico é imutável: o gatilho só é desligado para limpar o banco de desenvolvimento
  await pool.query('ALTER TABLE stock_movements DISABLE TRIGGER stock_movements_immutable');
  await pool.query('DELETE FROM stock_movements WHERE product_id = $1', [productId ?? 0]);
  await pool.query('ALTER TABLE stock_movements ENABLE TRIGGER stock_movements_immutable');
  await pool.query('DELETE FROM products WHERE id = $1', [productId ?? 0]);
  await pool.query('DELETE FROM users WHERE id = ANY($1)', [users]);
  await pool.end();
  server.close();
});

async function session(role) {
  const email = `${role}${stamp}@cadastros.local`;
  users.push((await createUser({ name: role, email, password: 'senha-forte-1', role })).id);
  const res = await call('/auth/login', null, { email, password: 'senha-forte-1' });
  return res.headers.get('set-cookie').split(';')[0];
}
function call(path, cookie, body, method = body ? 'POST' : 'GET') {
  return fetch(`http://localhost:${server.address().port}${path}`, {
    method, headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID(), ...(cookie && { cookie }) }, body: body && JSON.stringify(body),
  });
}

test('cadastros, permissões e estoque', async () => {
  const admin = await session('ADMIN');
  const operator = await session('OPERATOR');
  assert.equal((await call('/customers', operator, { full_name: 'X', cpf: '111.111.111-11' })).status, 400);

  const product = { name: `Produto ${stamp}`, cost_price: '10,50', sale_price: '20', initial_quantity: '3' };
  assert.equal((await call('/products', operator, product)).status, 403);
  const created = await (await call('/products', admin, product)).json();
  productId = created.id;
  assert.equal(created.stock_quantity, 3);
  const [seen] = (await (await call(`/products?q=${stamp}`, operator)).json()).rows;
  assert.equal(seen.cost_price, undefined);

  // tela de produtos: lista com filtros e resumo; o custo só aparece para o empresário
  const asAdmin = await (await call(`/products/list?q=${stamp}&stock=low`, admin)).json();
  assert.deepEqual([asAdmin.count, asAdmin.rows[0].cost_price], [1, '10.50']);
  const asOperator = await (await call(`/products/list?q=${stamp}`, operator)).json();
  assert.equal(asOperator.rows[0].cost_price, undefined);
  assert.equal((await (await call(`/products/list?q=${stamp}&stock=out`, admin)).json()).count, 0);
  assert.equal(typeof (await (await call('/products/summary', admin)).json()).cost_value, 'string');
  assert.equal((await (await call('/products/summary', operator)).json()).cost_value, undefined);

  // duas baixas simultâneas de 2 sobre 3 peças: só uma pode passar
  const body = { product_id: productId, quantity_delta: -2, reason: 'teste' };
  const results = await Promise.all([call('/stock/adjustments', admin, body), call('/stock/adjustments', admin, body)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 422]);
  await assert.rejects(pool.query('DELETE FROM stock_movements WHERE product_id = $1', [productId]));
});
