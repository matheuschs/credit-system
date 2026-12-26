import { AppError } from '../../utils/AppError.js';
import { env } from '../../config/env.js';
import { createSheet, receiveInstallments, sheetsOf } from './credit.service.js';

const digits = (v) => String(v ?? '').replace(/\D/g, '');
export const validCpf = (cpf) => {
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
  return [9, 10].every((n) => {
    const sum = [...cpf.slice(0, n)].reduce((acc, d, i) => acc + Number(d) * (n + 1 - i), 0);
    return ((sum * 10) % 11) % 10 === Number(cpf[n]);
  });
};
const str = (v, max = 150) => (v == null ? '' : String(v).trim().slice(0, max));
const decimal = (cents) => (cents / 100).toFixed(2);

export function parseMoney(value) {
  let s = String(value ?? '').trim().replace(/\s/g, '');
  // "1,100" e "1.000" são milhares manuscritos; "120,00" e "1.200,00" são decimais
  if (/^\d{1,3},\d{3}$/.test(s)) s = s.replace(',', '');
  else s = s.replace(/\./g, '').replace(',', '.');
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}

function parseDayMonth(value, refDate) {
  const m = String(value ?? '').match(/^(\d{1,2})\s*[,/\-.]\s*(\d{1,2})$/);
  if (!m) return null;
  const day = Number(m[1]); const month = Number(m[2]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const [ry, rm] = String(refDate ?? '').split('-').map(Number);
  let year = ry || new Date().getFullYear();
  if (rm && month < rm - 2) year += 1; // virada de ano entre a venda e o pagamento
  const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const parsed = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== iso) return null;
  return iso;
}

// normaliza o JSON extraído do OCR para revisão humana; nunca grava no banco
export function normalize(raw, todayStr = new Date().toISOString().slice(0, 10)) {
  const c = raw?.customer ?? {};
  const s = raw?.sheet ?? {};
  const errors = [];
  const warnings = [];

  const cpf = digits(c.cpf);
  if (!validCpf(cpf)) errors.push('CPF inválido ou ilegível: confira os 11 dígitos');
  const full_name = str(c.full_name);
  if (!full_name) errors.push('Nome do cliente não identificado');

  const total_cents = parseMoney(s.total);
  const installments = Number(s.installments);
  if (!total_cents || total_cents <= 0) errors.push('Valor total da ficha não identificado');
  if (!Number.isInteger(installments) || installments < 1 || installments > 60) errors.push('Número de parcelas inválido');
  if (total_cents && installments > 0 && total_cents < installments) errors.push('O total é menor que o número de parcelas');
  if (s.parcel_amount) {
    const parcel = parseMoney(s.parcel_amount);
    if (parcel && installments > 0 && total_cents && Math.abs(parcel * installments - total_cents) > 1) {
      warnings.push(`Total (${decimal(total_cents)}) não corresponde a ${installments} x ${decimal(parcel)}: confira antes de salvar`);
    }
  }
  const description = str(s.description, 200) || 'Ficha importada';
  const sold_on = /^\d{4}-\d{2}-\d{2}$/.test(s.sold_on ?? '') ? s.sold_on : null;
  const first_due_date = /^\d{4}-\d{2}-\d{2}$/.test(s.first_due_date ?? '') ? s.first_due_date : null;
  if (!sold_on) warnings.push('Data da venda não identificada; será usada a data de hoje');

  const refDate = first_due_date || sold_on || todayStr;
  let running = total_cents;
  const payments = [];
  for (const p of (Array.isArray(raw?.payments) ? raw.payments : [])) {
    const amount_cents = parseMoney(p.amount);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(p.date ?? '') ? p.date : parseDayMonth(p.day_month, refDate);
    if (!date || !amount_cents || amount_cents <= 0) {
      warnings.push(`Linha de pagamento ignorada (data ou valor ilegível): ${p.day_month ?? '?'}`);
      continue;
    }
    if (date > todayStr) { errors.push(`Pagamento com data futura (${date}): confira o ano`); continue; }
    if (amount_cents > running) { errors.push(`Pagamento de ${decimal(amount_cents)} passa do saldo em aberto`); continue; }
    const balance_cents = parseMoney(p.balance);
    const expected = running - amount_cents;
    if (balance_cents !== null && Math.abs(balance_cents - expected) > 1) {
      errors.push(`Saldo não confere em ${date}: esperado ${decimal(expected)}, informado ${decimal(balance_cents)}`);
    }
    running = expected;
    payments.push({ date, amount: decimal(amount_cents), amount_cents, balance: decimal(expected) });
  }

  let resolvedFirstDue = first_due_date;
  const firstRow = Array.isArray(raw?.payments) ? raw.payments[0] : null;
  if (!resolvedFirstDue && firstRow) {
    resolvedFirstDue = /^\d{4}-\d{2}-\d{2}$/.test(firstRow.date ?? '')
      ? firstRow.date
      : parseDayMonth(firstRow.day_month, refDate);
    if (resolvedFirstDue) warnings.push(`Primeiro vencimento inferido da primeira data da tabela (${resolvedFirstDue}): confira antes de salvar`);
  }

  for (const note of (Array.isArray(raw?.needs_review) ? raw.needs_review : [])) {
    if (typeof note === 'string' && note.trim()) warnings.push(note.trim());
  }
  const due_markers = (Array.isArray(raw?.due_markers) ? raw.due_markers : []).map((v) => String(v).trim()).filter(Boolean);
  if (due_markers.length) warnings.push(`Datas destacadas sem valor (não viraram pagamento): ${due_markers.join(', ')}`);

  return {
    customer: {
      full_name, cpf, phone: str(c.phone, 20), street: str(c.street, 120),
      street_number: str(c.street_number, 20), district: str(c.district, 120), city: str(c.city, 120),
    },
    sheet: { description, total: decimal(total_cents ?? 0), total_cents: total_cents ?? 0, installments: installments || null, sold_on, first_due_date: resolvedFirstDue },
    payments,
    due_markers,
    warnings,
    errors,
  };
}

// grava cliente (se novo), ficha e histórico de pagamentos em uma única transação
export async function importFicha(db, raw, user, todayStr) {
  if (!todayStr) {
    const { rows: [clock] } = await db.query("SELECT to_char(now() AT TIME ZONE $1, 'YYYY-MM-DD') AS today", [env.STORE_TIMEZONE]);
    todayStr = clock.today;
  }
  const data = normalize(raw, todayStr);
  if (data.errors.length) throw new AppError(422, data.errors.join('. '));
  const { rows: [method] } = await db.query("SELECT id FROM payment_methods WHERE code = 'CASH' AND active");
  if (!method) throw new AppError(422, 'Forma de pagamento Dinheiro não está disponível');

  const { rows: [existing] } = await db.query('SELECT id FROM customers WHERE cpf = $1', [data.customer.cpf]);
  let customerId = existing?.id;
  let createdCustomer = false;
  if (!customerId) {
    const { rows: [created] } = await db.query(
      `INSERT INTO customers (full_name, cpf, phone, street, street_number, district, city)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [data.customer.full_name, data.customer.cpf, data.customer.phone || null, data.customer.street || null,
        data.customer.street_number || null, data.customer.district || null, data.customer.city || null],
    );
    customerId = created.id;
    createdCustomer = true;
  }

  const sheet = await createSheet(db, customerId, {
    description: data.sheet.description,
    sold_on: data.sheet.sold_on ?? todayStr,
    total: data.sheet.total,
    installments: data.sheet.installments,
    first_due_date: data.sheet.first_due_date ?? data.sheet.sold_on ?? todayStr,
  }, user);

  const detail = (await sheetsOf(db, customerId)).find((x) => String(x.id) === String(sheet.id));
  const installmentIds = detail?.installments.map((i) => i.id) ?? [];
  let paid = 0;
  for (let i = 0; i < data.payments.length; i += 1) {
    const p = data.payments[i];
    await receiveInstallments(db, customerId, {
      payment_method_id: method.id,
      amount: p.amount,
      paid_on: p.date,
      sale_id: sheet.id,
      noCash: true, // histórico de papel não entra no caixa atual
      ...(installmentIds[i] ? { installment_ids: [installmentIds[i]] } : {}),
    }, user);
    paid += 1;
  }
  return {
    customer_id: customerId, created_customer: createdCustomer,
    sale_id: sheet.id, payments: paid, warnings: data.warnings,
  };
}
