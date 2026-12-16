import { z } from 'zod';

export const required = (max) => z.string().trim().min(1, 'Preencha os campos obrigatórios').max(max);
// campo opcional: texto vazio vira NULL
export const optional = (max) => z.string().trim().max(max).nullish().transform((v) => (v === undefined ? undefined : v || null));
export const money = z.string().trim().transform((v) => v.replace(',', '.'))
  .pipe(z.string().regex(/^\d{1,10}(\.\d{1,2})?$/, 'Valor inválido. Use, por exemplo, 1250,90'));
export const id = z.string().regex(/^\d{1,15}$/, 'Identificador inválido');
