import { mkdirSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { createWorker, OEM, PSM } from 'tesseract.js';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/AppError.js';
import { validCpf } from './import.service.js';
import { parseOCR } from './ocr-parser.js';

// cache do modelo por idioma: baixado uma vez e reutilizado offline nas próximas execuções
const cachePath = path.resolve(process.cwd(), 'data', 'ocr');
mkdirSync(cachePath, { recursive: true });
const workers = new Map();

function getWorker(langs) {
  if (!workers.has(langs)) {
    const promise = createWorker(langs, OEM.LSTM_ONLY, { cachePath, logger: () => {} })
      .catch((e) => { workers.delete(langs); throw e; });
    workers.set(langs, promise);
  }
  return workers.get(langs);
}

// prepara versões ampliadas, com contraste e nitidez para letra manuscrita e cartão pequeno
async function prepareVariants(buffer) {
  const base = sharp(buffer, { failOn: 'none' }).rotate();
  const meta = await base.metadata();
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (width < 40 || height < 40) throw new AppError(400, 'Imagem muito pequena para leitura');

  const factor = Math.min(3, Math.max(2, 2200 / Math.max(width, height)));
  const up = base.clone()
    .resize({ width: Math.round(width * factor), height: Math.round(height * factor), kernel: 'lanczos3' })
    .grayscale()
    .normalise()
    .sharpen({ sigma: 1, m1: 0.4, m2: 2 });

  const clean = await up.clone().png().toBuffer();
  const binary = await up.clone().blur(0.5).threshold(165).png().toBuffer();

  // remove fundo uniforme ao redor do cartão (borda escura ou branca da foto)
  let trimmed = null;
  try {
    const t = await up.clone().trim({ threshold: 28 }).toBuffer({ resolveWithObject: true });
    const ratio = (t.info.width * t.info.height) / (width * height * factor * factor);
    if (ratio > 0.05 && ratio < 0.92) {
      const zoom = Math.min(3, 2400 / Math.max(t.info.width, t.info.height));
      trimmed = await sharp(t.data)
        .resize({ width: Math.round(t.info.width * zoom), height: Math.round(t.info.height * zoom), kernel: 'lanczos3' })
        .png().toBuffer();
    }
  } catch { /* foto sem borda uniforme: usa a imagem inteira */ }

  return [
    ...(trimmed ? [{ image: trimmed, psm: PSM.AUTO, langs: 'por+eng', rotateAuto: true }] : []),
    { image: clean, psm: PSM.AUTO, langs: 'por+eng', rotateAuto: true },
    { image: binary, psm: PSM.SINGLE_BLOCK, langs: 'por+eng' },
    { image: clean, psm: PSM.SPARSE_TEXT, langs: 'por' },
  ];
}

function scoreParse(raw) {
  const c = raw?.customer ?? {};
  const s = raw?.sheet ?? {};
  const cpf = String(c.cpf ?? '').replace(/\D/g, '');
  let score = validCpf(cpf) ? 50 : (cpf.length >= 11 ? 10 : 0);
  if (String(c.full_name ?? '').replace(/[^A-Za-zÀ-ÿ]/g, '').length >= 4) score += 25;
  const inst = Number(s.installments);
  if (Number.isInteger(inst) && inst >= 1 && inst <= 60) score += 20;
  if (s.total) score += 20;
  if (s.sold_on) score += 8;
  score += Math.min(raw?.payments?.length ?? 0, 8) * 4;
  score += Math.min(raw?.due_markers?.length ?? 0, 5) * 2;
  return score;
}

function mergeBest(results) {
  if (!results.length) return parseOCR({ text: '', words: [] });
  const ranked = [...results].sort((a, b) => b.score - a.score);
  const out = structuredClone(ranked[0].raw);
  const has = (v) => String(v ?? '').trim().length > 0;
  const notes = new Set(out.needs_review ?? []);
  for (const { raw } of ranked.slice(1)) {
    if (!validCpf(String(out.customer.cpf ?? '').replace(/\D/g, ''))
      && validCpf(String(raw.customer.cpf ?? '').replace(/\D/g, ''))) {
      out.customer.cpf = raw.customer.cpf;
      (raw.needs_review ?? []).filter((n) => /dígitos verificadores/i.test(n)).forEach((n) => notes.add(n));
    }
    for (const key of ['full_name', 'phone', 'street', 'street_number', 'district', 'city']) {
      if (!has(out.customer[key]) && has(raw.customer[key])) out.customer[key] = raw.customer[key];
    }
    for (const key of ['installments', 'total', 'parcel_amount', 'sold_on']) {
      if (!has(out.sheet[key]) && has(raw.sheet[key])) out.sheet[key] = raw.sheet[key];
    }
    if (!out.payments.length && raw.payments.length) out.payments = raw.payments;
    if (!out.due_markers.length && raw.due_markers.length) out.due_markers = raw.due_markers;
  }
  out.needs_review = [...notes];
  return out;
}

export async function extractFicha(buffer) {
  try {
    const variants = await prepareVariants(buffer);
    const results = [];
    for (const v of variants) {
      let raw;
      try {
        raw = await recognizeVariant(v);
      } catch { continue; } // uma passada com falha não invalida as demais
      const score = scoreParse(raw);
      results.push({ score, raw });
      if (score >= 125) break; // já extraiu os campos essenciais
    }
    return mergeBest(results);
  } catch (e) {
    if (e instanceof AppError) throw e;
    throw new AppError(502, `Não foi possível ler a foto pelo OCR: ${e.message}`);
  }
}

async function recognizeVariant(v) {
  const worker = await getWorker(v.langs);
  await worker.setParameters({ tessedit_pageseg_mode: v.psm, preserve_interword_spaces: '1' });
  const { data } = await worker.recognize(v.image, v.rotateAuto ? { rotateAuto: true } : {}, { text: true, blocks: true });
  const words = [];
  for (const block of data.blocks ?? []) {
    for (const para of block.paragraphs ?? []) {
      for (const line of para.lines ?? []) {
        for (const word of line.words ?? []) {
          words.push({
            text: word.text,
            left: word.bbox.x0, top: word.bbox.y0,
            width: word.bbox.x1 - word.bbox.x0, height: word.bbox.y1 - word.bbox.y0,
            conf: word.confidence,
          });
        }
      }
    }
  }
  return parseOCR({ text: data.text, words });
}
