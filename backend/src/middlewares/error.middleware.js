import { ZodError } from 'zod';

export function errorMiddleware(error, req, res, next) {
  if (error instanceof ZodError) {
    return res.status(400).json({ error: error.issues.map((i) => i.message).join('. ') });
  }
  if (error.code === '23505') {
    const messages = {
      cash_opening_once: 'O saldo inicial desse local já foi informado',
      categories_name_unique: 'Essa categoria já existe',
      users_email_unique: 'Este e-mail já está cadastrado',
      customers_cpf_unique: 'Este CPF já está cadastrado',
      suppliers_document_unique: 'Este documento já está cadastrado',
      products_code_unique: 'Este código já está em uso',
    };
    return res.status(409).json({ error: messages[error.constraint] ?? 'Registro duplicado' });
  }
  if (error.code === '23503') return res.status(422).json({ error: 'Categoria ou forma de pagamento inválida' });
  const status = error.status ?? 500;
  if (status >= 500) console.error({ requestId: req.id, code: error.code, constraint: error.constraint });
  res.status(status).json({ error: status >= 500 ? 'Erro interno' : error.message });
}
