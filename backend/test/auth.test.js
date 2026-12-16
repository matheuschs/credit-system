import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { app } from '../src/app.js';
import { pool } from '../src/config/database.js';
import { createUser } from '../src/modules/users/users.service.js';

const server = app.listen(0);
const base = `http://localhost:${server.address().port}`;
const stamp = Date.now();
const emails = [`admin${stamp}@teste.local`, `op${stamp}@teste.local`];
after(async () => {
  await pool.query('DELETE FROM users WHERE email = ANY($1)', [emails]);
  await pool.end();
  server.close();
});

const call = (path, { cookie, body, method = body ? 'POST' : 'GET' } = {}) =>
  fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(cookie && { cookie }) }, body: body && JSON.stringify(body) });

async function signIn(email, password = 'senha-forte-1') {
  const res = await call('/auth/login', { body: { email, password } });
  return { status: res.status, cookie: res.headers.get('set-cookie')?.split(';')[0] };
}

test('autenticação e permissões', async () => {
  const admin = await createUser({ name: 'Admin', email: emails[0], password: 'senha-forte-1', role: 'ADMIN' });
  assert.equal((await call('/users')).status, 401);
  assert.equal((await signIn(emails[0], 'errada')).status, 401);

  const { cookie } = await signIn(emails[0]);
  const created = await call('/users', { cookie, body: { name: 'Op', email: emails[1], password: 'senha-forte-1', role: 'OPERATOR' } });
  assert.equal(created.status, 201);
  const op = await created.json();
  assert.equal(op.password_hash, undefined);

  const opSession = await signIn(emails[1]);
  assert.equal((await call('/users', { cookie: opSession.cookie })).status, 403);
  await call(`/users/${op.id}`, { cookie, method: 'PATCH', body: { active: false } });
  assert.equal((await call('/auth/me', { cookie: opSession.cookie })).status, 401);
  assert.equal((await call(`/users/${admin.id}`, { cookie, method: 'PATCH', body: { active: false } })).status, 422);

  assert.equal((await call('/auth/logout', { cookie, method: 'POST' })).status, 204);
  assert.equal((await call('/auth/me', { cookie })).status, 401);
});

test('troca de senha encerra as sessões', async () => {
  const { cookie } = await signIn(emails[0]);
  const change = (current) => call('/auth/password', { cookie, body: { current, next: 'outra-senha-2' } });
  assert.equal((await change('errada')).status, 422);
  assert.equal((await change('senha-forte-1')).status, 204);
  assert.equal((await call('/auth/me', { cookie })).status, 401);
  assert.equal((await signIn(emails[0], 'outra-senha-2')).status, 200);
});
