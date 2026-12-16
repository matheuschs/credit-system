import { z } from 'zod';

export const passwordSchema = z.object({
  current: z.string().min(1, 'Informe a senha atual').max(72),
  next: z.string().min(8, 'A nova senha precisa de ao menos 8 caracteres')
    .refine((v) => Buffer.byteLength(v) <= 72, 'Senha longa demais'),
});

export const loginSchema = z.object({
  email: z.string().trim().email('E-mail inválido'),
  password: z.string().min(1, 'Informe a senha').max(72),
});
