import { test } from 'node:test';
import assert from 'node:assert/strict';

// palavras/coordenadas simulando o OCR da foto de exemplo
const w = (text, left, top, conf = 85, width = 60, height = 30) =>
  ({ text, left, top, width, height, conf });

const WORDS = [
  w('CREDIÁRIO', 100, 100),
  w('cllni88992091708', 260, 150, 55),
  w('Prestação:', 100, 210), w('CPF:', 260, 210), w('624.963.073-22', 340, 210, 68),
  w('Nome:', 100, 280), w('Ingndy', 200, 280, 60), w('Morais', 350, 280, 62), w('de', 500, 280), w('Faitas', 560, 280, 58),
  w('Rua:', 100, 350), w('Ernestina', 200, 350, 65), w('Subrinho', 350, 350, 60), w('Nº', 750, 350), w('136', 820, 350, 70), w('A', 880, 350),
  w('Cidade:', 100, 420), w('Jua', 220, 420, 55), w('29/07/26', 500, 420, 72),
  w('Bairro:', 100, 490), w('Timbuke', 220, 490, 60),
  w('Objeto:', 100, 560), w('Cooktop', 220, 560, 70), w('Mondial', 350, 560, 72), w('R$', 500, 560), w('10', 560, 560), w('x', 600, 560), w('120,00', 640, 560, 68),
  w('4', 100, 630), w('Bocas', 150, 630), w('Gás', 250, 630), w('De', 700, 630), w('de', 820, 630), w('1.200,00', 880, 630, 75),
  w('DATA', 120, 720), w('IMP.', 260, 720), w('SALDO', 400, 720), w('DATA', 580, 720), w('IMP.', 720, 720), w('SALDO', 860, 720),
  w('30,8', 120, 790, 70), w('100', 260, 790, 78), w('1,100', 400, 790, 72),
  w('30,9', 120, 860, 70), w('100', 260, 860, 78), w('1.000', 400, 860, 72),
  w('5,11', 120, 930, 64),
  w('2,11', 120, 1000, 70), w('50', 260, 1000, 80), w('950', 400, 1000, 74),
  w('6,12', 120, 1070, 62),
  w('10,12', 120, 1140, 62),
  w('Mantenha', 240, 1300), w('seu', 360, 1300), w('crédito', 430, 1300), w('em', 550, 1300), w('dia.', 610, 1300),
];

test('parseOCR extrai cliente, objeto, parcelas, pagamentos e datas destacadas', async () => {
  const { parseOCR } = await import('../src/modules/credit/ocr-parser.js');
  const raw = parseOCR({ text: 'CREDIÁRIO ...', words: WORDS });
  assert.equal(raw.customer.cpf, '624.963.073-22');
  assert.match(raw.customer.full_name, /Ingndy/i);
  assert.equal(raw.customer.street, 'Ernestina Subrinho');
  assert.equal(raw.customer.street_number, '136 A');
  assert.equal(raw.customer.district, 'Timbuke');
  assert.equal(raw.customer.city, 'Jua');
  assert.ok(raw.customer.phone);
  assert.match(raw.sheet.description, /Cooktop Mondial/i);
  assert.equal(raw.sheet.total, '1.200,00');
  assert.equal(Number(raw.sheet.installments), 10);
  assert.equal(raw.sheet.sold_on, '2026-07-29');
  assert.equal(raw.payments.length, 3);
  assert.deepEqual(raw.payments.map((p) => p.day_month), ['30,8', '30,9', '2,11']);
  assert.deepEqual(raw.payments.map((p) => p.amount), ['100', '100', '50']);
  assert.deepEqual(raw.due_markers, ['5,11', '6,12', '10,12']);
  assert.ok(raw.needs_review.length > 0, 'palavras manuscritas de baixa confiança devem gerar aviso');
  assert.equal(raw.ocr_text, 'CREDIÁRIO ...');
});

test('parseOCR recupera CPF e parcelas com letras confundidas e cabeçalho de tabela imperfeito', async () => {
  const { parseOCR } = await import('../src/modules/credit/ocr-parser.js');
  const words = [
    w('CPF:', 100, 100), w('624.963.073-2Z', 180, 100, 60),
    w('Nome:', 100, 160), w('Maria', 180, 160, 60), w('Silva', 260, 160, 62),
    w('Objeto:', 100, 220), w('Cooktop', 180, 220, 70), w('R$', 300, 220), w('1O', 340, 220, 55),
    w('x', 390, 220), w('120,00', 420, 220, 68), w('de', 520, 220), w('1.200,00', 560, 220, 72),
    w('DATA', 100, 300), w('IMP.', 240, 300), w('SALDO', 360, 300),
    w('DATA', 540, 300), w('IMP.', 680, 300), w('SALDC', 800, 300, 55),
    w('30,8', 100, 360, 65), w('100', 240, 360, 75), w('1,100', 360, 360, 70),
  ];
  const raw = parseOCR({ text: 'CPF: 624.963.073-2Z Nome: Maria Silva ... DATA IMP. SALDO DATA IMP. SALDC', words });
  assert.equal(raw.customer.cpf, '624.963.073-22');
  assert.equal(raw.customer.full_name, 'Maria Silva');
  assert.equal(Number(raw.sheet.installments), 10);
  assert.equal(raw.sheet.total, '1.200,00');
  assert.equal(raw.payments.length, 1);
  assert.deepEqual(raw.payments.map((p) => [p.day_month, p.amount, p.balance]), [['30,8', '100', '1,100']]);
});
