import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { createWorker, OEM } from 'tesseract.js';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/AppError.js';
import { parseOCR } from './ocr-parser.js';

// cache do modelo por idioma: baixado uma vez e reutilizado offline nas próximas execuções
const cachePath = path.resolve(process.cwd(), 'data', 'ocr');
mkdirSync(cachePath, { recursive: true });
let workerPromise;

function getWorker() {
  if (!workerPromise) {
    workerPromise = createWorker(env.OCR_LANG, OEM.LSTM_ONLY, { cachePath, logger: () => {} })
      .catch((e) => { workerPromise = null; throw e; });
  }
  return workerPromise;
}

export async function extractFicha(buffer) {
  try {
    const worker = await getWorker();
    const { data } = await worker.recognize(buffer, {}, { text: true, blocks: true });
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
  } catch (e) {
    throw new AppError(502, `Não foi possível ler a foto pelo OCR: ${e.message}`);
  }
}
