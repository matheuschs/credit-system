import { z } from 'zod';
import { crud } from '../../utils/crud.js';
import { optional, required } from '../../utils/fields.js';

function validCpf(cpf) {
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
  return [9, 10].every((n) => {
    const sum = [...cpf.slice(0, n)].reduce((acc, d, i) => acc + Number(d) * (n + 1 - i), 0);
    return ((sum * 10) % 11) % 10 === Number(cpf[n]);
  });
}

const schema = z.object({
  full_name: required(150),
  cpf: z.string().transform((v) => v.replace(/[.\-\s]/g, '')).refine(validCpf, 'CPF inválido'),
  phone: optional(20), street: optional(120), street_number: optional(20), district: optional(120), city: optional(120),
});

export const customersRoutes = crud({
  table: 'customers', schema, nameColumn: 'full_name',
  searchColumns: ['full_name', 'cpf', 'phone'], adminSearchColumns: ['cpf', 'phone'],
  adminColumns: ['phone', 'street', 'street_number', 'district', 'city'],
});
