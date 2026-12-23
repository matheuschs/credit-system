import { createHash } from 'node:crypto';
import { z } from 'zod';
import { AppError } from './AppError.js';
import { transaction } from './transaction.js';

const canonical = (value) => Array.isArray(value) ? value.map(canonical)
  : value && typeof value === 'object'
    ? Object.fromEntries(Object.keys(value).sort().map((k) => [k, canonical(value[k])]))
    : value;

// grava a chave na mesma transação da operação: repetir o pedido não lança de novo
export const idempotent = (work) => async (req, res) => {
  const key = z.string().uuid('Cabeçalho Idempotency-Key ausente ou inválido').parse(req.get('Idempotency-Key'));
  const hash = createHash('sha256').update(JSON.stringify([req.originalUrl, canonical(req.body)])).digest('hex');
  const body = await transaction(async (client) => {
    const fresh = await client.query(
      'INSERT INTO idempotency_keys (user_id, key, request_hash) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
      [req.user.id, key, hash],
    );
    if (!fresh.rowCount) {
      const { rows } = await client.query('SELECT request_hash, response_body FROM idempotency_keys WHERE user_id = $1 AND key = $2', [req.user.id, key]);
      if (rows[0].request_hash !== hash) throw new AppError(422, 'Pedido diferente com a mesma chave. Confira o histórico antes de repetir');
      return rows[0].response_body;
    }
    const result = await work(req, client);
    await client.query('UPDATE idempotency_keys SET response_body = $3 WHERE user_id = $1 AND key = $2', [req.user.id, key, JSON.stringify(result)]);
    return result;
  });
  // chaves são mantidas para impedir replay de operações financeiras
  res.status(201).json(body);
};
