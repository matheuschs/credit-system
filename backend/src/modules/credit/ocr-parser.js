import { env } from '../../config/env.js';
import { validCpf } from './import.service.js';

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^A-Z0-9.,/\-]/gi, '').toUpperCase();
const compact = (s) => norm(s).replace(/[^A-Z0-9]/g, '');
const MONEY = /^\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,2})?$|^\d+(?:[.,]\d{1,2})?$/;
const DAY_MONTH = /^(\d{1,2})[,/\-.](\d{1,2})$/;
const FULL_DATE = /^(\d{2})\/(\d{2})\/(\d{2})$/;

function lev(a, b) {
  if (Math.abs(a.length - b.length) > 1) return 3;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 0; j <= b.length; j += 1) dp[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}

// rótulos impressos; tolera 1 erro de OCR na palavra
const LABELS = [
  ['PRESTACAO', 'prestacao'], ['CPF', 'cpf'], ['NOME', 'full_name'], ['RUA', 'street'],
  ['NUMERO', 'street_number'], ['CIDADE', 'city'], ['BAIRRO', 'district'], ['OBJETO', 'description'],
];
function labelOf(word) {
  const c = compact(word);
  if (!c) return null;
  if (c === 'N' || c === 'NO' || c === 'NUM' || lev(c, 'NUMERO') <= 1) return 'street_number';
  for (const [key, field] of LABELS) {
    if (c === key || (key.length >= 4 && lev(c, key) <= 1)) return field;
  }
  return null;
}

function groupLines(words) {
  const list = [...(words ?? [])].sort((a, b) => (a.top - b.top) || (a.left - b.left));
  const heights = list.map((x) => x.height || 30).sort((a, b) => a - b);
  const tolerance = Math.max(14, (heights[Math.floor(heights.length / 2)] ?? 30) * 0.75);
  const lines = [];
  for (const word of list) {
    const line = lines.find((l) => Math.abs(l.top - word.top) <= tolerance);
    if (line) { line.words.push(word); line.top = (line.top * (line.words.length - 1) + word.top) / line.words.length; }
    else lines.push({ top: word.top, words: [word] });
  }
  return lines.map((l) => ({ ...l, words: l.words.sort((a, b) => a.left - b.left) }))
    .sort((a, b) => a.top - b.top);
}

function splitColumns(line, columns) {
  const mid = (columns[2] + columns[3]) / 2;
  return { left: line.words.filter((w) => w.left < mid), right: line.words.filter((w) => w.left >= mid) };
}

function tableRow(words) {
  const date = words.find((w) => DAY_MONTH.test(String(w.text).trim()));
  if (!date) return null;
  const values = words.filter((w) => w !== date && MONEY.test(String(w.text).trim()));
  return { day_month: date.text.trim(), amount: values[0]?.text.trim() ?? null, balance: values[1]?.text.trim() ?? null };
}

// letras frequentemente confundidas com dígitos na letra manuscrita
const DIGIT_CONFUSIONS = { O: '0', Q: '0', D: '0', I: '1', L: '1', Z: '2', E: '3', A: '4', S: '5', G: '6', T: '7', B: '8' };
function asDigits(s) {
  return String(s ?? '').toUpperCase().replace(/[OQDILZSEAGTB]/g, (ch) => DIGIT_CONFUSIONS[ch] ?? ch)
    .replace(/\D/g, '');
}
function numericView(text) {
  return String(text ?? '').split(/\s+/).map((tok) => {
    const t = tok.replace(/[^0-9A-Za-z.,\-/]/g, '');
    const letters = (t.match(/[A-Za-z]/g) ?? []).length;
    if (!t || letters > t.length / 2) return tok;
    return t.replace(/[xX]/g, ' x ').split(/\s+/)
      .map((part) => (part === 'x' ? 'x' : asDigits(part))).join(' ');
  }).join(' ');
}

// recupera CPF mesmo quando o OCR trocou letras por dígitos ou partiu a linha
function salvageCpf(text, notes) {
  const view = numericView(text);
  const compactView = view.replace(/\s+/g, '');
  const candidates = [];
  for (const haystack of [view, compactView]) {
    for (const m of haystack.matchAll(/(?<!\d)(\d{3}[.\s-]?\d{3}[.\s-]?\d{3}[.\s-]?\d{2})(?!\d)/g)) {
      const c = asDigits(m[1]);
      if (c.length === 11) candidates.push(c);
    }
  }
  for (const c of candidates) {
    if (validCpf(c)) return c;
  }
  // se só os 2 últimos dígitos (verificadores) foram lidos errado, corrige e avisa
  for (const c of candidates) {
    const prefix = c.slice(0, 9);
    for (let d1 = 0; d1 < 10; d1 += 1) {
      for (let d2 = 0; d2 < 10; d2 += 1) {
        const repaired = `${prefix}${d1}${d2}`;
        if (validCpf(repaired)) {
          notes.push(`Dígitos verificadores do CPF ajustados para ${repaired}: confira antes de salvar`);
          return repaired;
        }
      }
    }
  }
  return null;
}

// transforma texto + caixas do Tesseract no contrato JSON da ficha
export function parseOCR(page) {
  const lines = groupLines(page?.words);
  const needs_review = [];
  const lowConf = (page?.words ?? []).filter((w) => Number(w.conf ?? 100) < env.OCR_CONF_MIN);
  for (const w of lowConf.slice(0, 10)) needs_review.push(`Leitura incerta: "${w.text}" (${Math.round(w.conf)}%)`);

  const customer = { full_name: null, cpf: null, phone: null, street: null, street_number: null, district: null, city: null };
  const sheet = { description: null, total: null, installments: null, sold_on: null, first_due_date: null };
  const payments = [];
  const due_markers = [];
  let columns = null;
  let headerTop = Infinity;
  let prestacaoTop = null;
  const objectLines = [];

  for (const line of lines) {
    const text = line.words.map((w) => w.text).join(' ');
    const upper = norm(text);
    if (/^MANTENHA|PEDIMOSAVISAR/.test(compact(text))) break; // rodapé impresso

    if (upper.includes('DATA') && upper.includes('IMP') && /SALD/.test(upper)) {
      const found = line.words.filter((w) => {
        const c = compact(w.text);
        return c === 'DATA' || lev(c, 'IMP') <= 1 || lev(c, 'SALDO') <= 1;
      }).map((w) => (w.left + (w.width ?? 60) / 2));
      if (found.length >= 6) { columns = found; headerTop = line.top; continue; }
    }
    if (columns && columns.length >= 6) {
      const halves = splitColumns(line, columns);
      for (const half of [halves.left, halves.right]) {
        const row = tableRow(half);
        if (!row) continue;
        if (row.amount) payments.push(row);
        else due_markers.push(row.day_month);
      }
      continue;
    }

    const seen = new Set();
    const labels = line.words.map((w, i) => ({ field: labelOf(w.text), i, colon: /[:：]/.test(w.text) }))
      .filter((x) => x.field)
      .filter((x) => { if (x.colon) { seen.add(x.field); return true; } if (seen.has(x.field)) return false; seen.add(x.field); return true; });
    if (labels.length) {
      if (!prestacaoTop && labels.some((l) => l.field === 'prestacao')) {
        prestacaoTop = line.top;
        const phone = line.words.find((w) => /\d{9,}/.test(String(w.text).replace(/\D/g, '')));
        if (phone) customer.phone = phone.text.trim();
      }
      for (let k = 0; k < labels.length; k += 1) {
        const { field, i } = labels[k];
        const end = labels[k + 1]?.i ?? line.words.length;
        const value = line.words.slice(i + 1, end).map((w) => w.text.trim()).join(' ').trim();
        if (!value || field === 'prestacao') continue;
        if (field === 'city') {
          const date = value.match(/(\d{2})\/(\d{2})\/(\d{2})/);
          if (date) sheet.sold_on = `20${date[3]}-${date[2]}-${date[1]}`;
          customer[field] = value.replace(/(\d{2})\/(\d{2})\/(\d{2})/, '').trim() || null;
        } else if (field === 'street_number') {
          customer.street_number = [customer.street_number, value].filter(Boolean).join(' ') || null;
        } else if (field === 'description') {
          sheet.description = value;
        } else {
          customer[field] = value;
        }
      }
      if (labels.some((l) => l.field === 'description')) objectLines.push(line);
    } else if (prestacaoTop === null && /\d{10,}/.test(compact(text))) {
      customer.phone = text.trim();
    } else if (objectLines.length && line.top < headerTop) {
      objectLines.push(line);
    }
  }

  const objectText = objectLines.map((l) => l.words.map((w) => w.text).join(' ')).join(' ').trim();
  if (objectText) {
    sheet.description = objectText;
    const inst = objectText.match(/(\d{1,2})\s*[xX]\s*([\d.,]+)/);
    if (inst) { sheet.installments = Number(inst[1]); sheet.parcel_amount = inst[2]; }
    const totals = objectText.match(/\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{2})?/g) ?? [];
    if (totals.length) sheet.total = totals.sort((a, b) => b.replace(/\D/g, '').length - a.replace(/\D/g, '').length)[0];
    else if (inst) sheet.total = inst[2];
  }
  const fullText = page?.text ?? lines.map((l) => l.words.map((w) => w.text).join(' ')).join('\n');
  if (customer.cpf && validCpf(asDigits(customer.cpf))) {
    const c = asDigits(customer.cpf);
    customer.cpf = `${c.slice(0, 3)}.${c.slice(3, 6)}.${c.slice(6, 9)}-${c.slice(9)}`;
  } else {
    const found = salvageCpf(fullText, needs_review);
    if (found) customer.cpf = `${found.slice(0, 3)}.${found.slice(3, 6)}.${found.slice(6, 9)}-${found.slice(9)}`;
  }
  if (!sheet.installments) {
    const inst = numericView(objectText || fullText).match(/(\d{1,2})\s*[xX]\s*([\d.,]+)/);
    if (inst && Number(inst[1]) >= 1 && Number(inst[1]) <= 60) {
      sheet.installments = Number(inst[1]);
      sheet.parcel_amount ??= inst[2];
    }
  }
  payments.sort((a, b) => {
    const [da, ma] = a.day_month.split(/[,/\-.]/).map(Number);
    const [db, mb] = b.day_month.split(/[,/\-.]/).map(Number);
    return (ma - mb) || (da - db);
  });
  if (!customer.cpf) needs_review.push('CPF não identificado no OCR');
  if (!customer.full_name) needs_review.push('Nome não identificado no OCR');
  if (!sheet.total) needs_review.push('Valor total não identificado no OCR');

  return { customer, sheet, payments, due_markers, needs_review, ocr_text: page?.text ?? '' };
}
