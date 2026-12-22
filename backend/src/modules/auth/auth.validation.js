import { z } from 'zod';

export const passwordSchema = z.object({
  current: z.string().min(1, 'Informe a senha atual').max(72),
  next: z.string().min(12, 'A nova senha precisa de ao menos 12 caracteres')
    .refine((v) => Buffer.byteLength(v) <= 72, 'Senha longa demais'),
}).refine((v) => v.next !== v.current, 'A nova senha deve ser diferente da atual');

export const loginSchema = z.object({
  email: z.string().trim().email('E-mail inválido'),
  password: z.string().min(1, 'Informe a senha').max(72),
});
