import { Router } from 'express';
import { pool } from '../config/database.js';
import { authenticate, requireRole } from '../middlewares/auth.middleware.js';
import { AppError } from './AppError.js';
import { id } from './fields.js';
import { maskCpf } from './pii.js';

// nomes de tabela e coluna vêm só do código (o zod descarta chaves desconhecidas)
export async function insert(db, table, data) {
  const keys = Object.keys(data).filter((k) => data[k] !== undefined);
  const { rows } = await db.query(
    `INSERT INTO ${table} (${keys.join()}) VALUES (${keys.map((_, i) => `$${i + 1}`).join()}) RETURNING *`,
    keys.map((k) => data[k]),
  );
  return rows[0];
}

export function crud({ table, schema, nameColumn, searchColumns, adminSearchColumns = [], adminWrites = false, adminColumns = [], create }) {
  const router = Router().use(authenticate);
  const write = adminWrites ? [requireRole('ADMIN')] : [];
  const view = (row, user) => {
    if (user.role !== 'ADMIN') {
      adminColumns.forEach((c) => delete row[c]);
      if (Object.hasOwn(row, 'cpf')) row.cpf = maskCpf(row.cpf);
    }
    return row;
  };

  router.get('/', async (req, res) => {
    const q = String(req.query.q ?? '').replace(/[\\%_]/g, '\\$&');
    const page = Math.min(Math.max(parseInt(req.query.page, 10) || 1, 1), 100000);
    const cols = req.user.role === 'ADMIN' ? searchColumns : searchColumns.filter((c) => !adminSearchColumns.includes(c));
    const where = cols.map((c) => `${c} ILIKE $1`).join(' OR ');
    const { rows } = await pool.query(
      `SELECT * FROM ${table} WHERE ${where} ORDER BY ${nameColumn}, id LIMIT 50 OFFSET $2`,
      [`%${q}%`, (page - 1) * 50],
    );
    res.json(rows.map((row) => view(row, req.user)));
  });

  router.post('/', ...write, async (req, res) => {
    const row = create ? await create(req) : await insert(pool, table, schema.parse(req.body));
    res.status(201).json(view(row, req.user));
  });

  router.patch('/:id', ...write, async (req, res) => {
    const rowId = id.parse(req.params.id);
    const data = schema.partial().parse(req.body);
    // inativar ou reativar é sempre ação do administrador
    if (typeof req.body.active === 'boolean') {
      if (req.user.role !== 'ADMIN') throw new AppError(403, 'Seu perfil não permite esta ação');
      data.active = req.body.active;
    }
    const keys = Object.keys(data).filter((k) => data[k] !== undefined);
    if (!keys.length) throw new AppError(400, 'Nada para alterar');
    const { rows } = await pool.query(
      `UPDATE ${table} SET ${keys.map((k, i) => `${k} = $${i + 2}`).join()}, updated_at = now() WHERE id = $1 RETURNING *`,
      [rowId, ...keys.map((k) => data[k])],
    );
    if (!rows[0]) throw new AppError(404, 'Registro não encontrado');
    res.json(view(rows[0], req.user));
  });

  return router;
}
