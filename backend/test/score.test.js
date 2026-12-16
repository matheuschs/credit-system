import { test } from 'node:test';
import assert from 'node:assert/strict';
import { customerScore, installmentPoints } from '../src/modules/credit/score.js';

const today = '2026-12-16';
const inst = (pays, extra = {}) => ({ id: 1, sale_id: 1, number: 1, amount: '50', due: '2026-10-10', changes: 0, pays, ...extra });
const pts = (i) => { const p = installmentPoints(i, today); return Math.round(p.base + p.bonus - p.penalty); };

test('nota de uma parcela de R$ 50', () => {
  assert.equal(pts(inst([{ day: '2026-10-10', credited: '50' }])), 100); // no dia
  assert.equal(pts(inst([{ day: '2026-10-12', credited: '50' }])), 100); // 2 dias de tolerância
  assert.equal(pts(inst([{ day: '2026-10-10', credited: '30' }, { day: '2026-10-15', credited: '20' }])), 88); // 30 no dia e 20 cinco dias depois
  assert.equal(pts(inst([{ day: '2026-10-10', credited: '30' }])), 60); // pagou menos
  assert.equal(pts(inst([])), 0); // não pagou
  assert.equal(pts(inst([{ day: '2026-10-10', credited: '50' }], { changes: 1 })), 90); // mudou o vencimento
});

test('score do cliente: começa na primeira parcela paga e premia adiantamento', () => {
  const a = inst([{ day: '2026-09-10', credited: '50' }], { id: 1, number: 1, due: '2026-09-10' });
  const b = inst([], { id: 2, number: 2, due: '2026-10-10' }); // não pagou: 0
  assert.equal(customerScore([a, b], today).score, 50);
  // parcela anterior à primeira paga não conta
  const old = inst([], { id: 3, number: 0, due: '2026-08-10' });
  assert.equal(customerScore([old, a, b], today).score, 50);
  // adiantamento de R$ 10 numa parcela futura soma pontos na hora
  const future = inst([{ day: '2026-12-01', credited: '10' }], { id: 4, number: 3, due: '2027-02-10' });
  assert.equal(customerScore([a, b, future], today).score, 55);
  // quem nunca pagou ainda não tem score
  assert.equal(customerScore([b], today).score, null);
});
