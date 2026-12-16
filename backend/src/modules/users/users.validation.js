import { z } from 'zod';

const fields = {
  name: z.string().trim().min(1, 'Informe o nome').max(120),
  email: z.string().trim().email('E-mail inválido').max(254),
  password: z.string().min(8, 'A senha precisa de ao menos 8 caracteres')
    .refine((v) => Buffer.byteLength(v) <= 72, 'Senha longa demais'),
  role: z.enum(['ADMIN', 'OPERATOR']),
};

export const createUserSchema = z.object(fields);
export const updateUserSchema = z.object({ ...fields, active: z.boolean() }).partial()
  .refine((v) => Object.keys(v).length, 'Nada para alterar');
