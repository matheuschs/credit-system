import bcrypt from 'bcryptjs';
import { pool } from '../../config/database.js';
import { AppError } from '../../utils/AppError.js';

const PUBLIC = 'id, name, email, role, active';

export async function listUsers() {
  return (await pool.query(`SELECT ${PUBLIC} FROM users ORDER BY name`)).rows;
}

export async function createUser({ name, email, password, role }) {
  const { rows } = await pool.query(
    `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING ${PUBLIC}`,
    [name, email, await bcrypt.hash(password, 12), role],
  );
  return rows[0];
}

export async function updateUser(id, data, actorId) {
  // impede que o sistema fique sem administrador
  if (id === String(actorId) && (data.active === false || data.role === 'OPERATOR')) {
    throw new AppError(422, 'Você não pode inativar ou rebaixar o próprio usuário');
  }
  const { rows: [current] } = await pool.query('SELECT email FROM users WHERE id = $1', [id]);
  const hash = data.password ? await bcrypt.hash(data.password, 12) : null;
  const revoke = Boolean(hash) || data.active === false || Boolean(data.email && data.email !== current?.email);
  const { rows } = await pool.query(
    `UPDATE users SET name = COALESCE($2, name), email = COALESCE($3, email), role = COALESCE($4, role),
       active = COALESCE($5, active), password_hash = COALESCE($6, password_hash),
       token_version = token_version + $7, updated_at = now()
     WHERE id = $1 RETURNING ${PUBLIC}`,
    [id, data.name, data.email, data.role, data.active, hash, revoke ? 1 : 0],
  );
  if (!rows[0]) throw new AppError(404, 'Usuário não encontrado');
  return rows[0];
}
