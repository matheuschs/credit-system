import { Router } from 'express';
import { pool } from '../config/database.js';
import { authenticate, requireRole } from '../middlewares/auth.middleware.js';
import { AppError } from './AppError.js';
import { id } from './fields.js';
import { maskCpf } from './pii.js';

const IDENT = /^[a-z_][a-z0-9_]*$/;
const ident = (name) => {
  if (typeof name !== 'string' || !IDENT.test(name)) throw new Error('Identificador SQL inválido');
  return name;
};

// valida identificadores antes de interpolar; valores continuam sempre parametrizados
export async function insert(db, table, data) {
  ident(table);
  const keys = Object.keys(data).filter((k) => data[k] !== undefined).map(ident);
  const { rows } = await db.query(
    `INSERT INTO ${table} (${keys.join()}) VALUES (${keys.map((_, i) => `$${i + 1}`).join()}) RETURNING *`,
    keys.map((k) => data[k]),
  );
  return rows[0];
}

export function crud({ table, schema, nameColumn, searchColumns, adminSearchColumns = [], adminWrites = false, adminColumns = [], create }) {
  ident(table); ident(nameColumn);
  searchColumns.forEach(ident); adminSearchColumns.forEach(ident); adminColumns.forEach(ident);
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
      `SELECT *, count(*) OVER ()::int AS total_rows FROM ${table} WHERE ${where} ORDER BY ${nameColumn}, id LIMIT 50 OFFSET $2`,
      [`%${q}%`, (page - 1) * 50],
    );
    const count = rows[0]?.total_rows ?? 0;
    res.json({ rows: rows.map((row) => { delete row.total_rows; return view(row, req.user); }), count, page_size: 50 });
  });

  router.post('/', ...write, async (req, res) => {
    const row = create ? await create(req) : await insert(pool, table, schema.parse(req.body));
    res.status(201).json(view(row, req.user));
  });

  router.patch('/:id', ...write, async (req, res) => {
    const rowId = id.parse(req.params.id);
    // CPF mascarado devolvido a OPERATOR não pode ser reenviado na edição
    const input = req.user.role === 'ADMIN' ? req.body : (({ cpf, ...rest }) => rest)(req.body);
    const data = schema.partial().parse(input);
    // inativar ou reativar é sempre ação do administrador
    if (typeof req.body.active === 'boolean') {
      if (req.user.role !== 'ADMIN') throw new AppError(403, 'Seu perfil não permite esta ação');
      data.active = req.body.active;
    }
    if (req.user.role !== 'ADMIN') delete data.cpf;
    const keys = Object.keys(data).filter((k) => data[k] !== undefined).map(ident);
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
