import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { pool } from '../../config/database.js';
import { AppError } from '../../utils/AppError.js';

// usado quando o e-mail não existe, para o tempo de resposta não revelar isso
const DUMMY_HASH = bcrypt.hashSync('senha-inexistente', 12);

export async function login({ email, password }) {
  const { rows } = await pool.query('SELECT * FROM users WHERE lower(email) = lower($1)', [email]);
  const user = rows[0];
  const ok = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);
  if (!ok || !user?.active) throw new AppError(401, 'E-mail ou senha incorretos');
  const token = jwt.sign({ version: user.token_version }, env.JWT_SECRET, { subject: String(user.id), expiresIn: '8h' });
  return { token, user: { id: user.id, name: user.name, email: user.email, role: user.role } };
}

export async function changePassword(id, { current, next }) {
  const { rows: [user] } = await pool.query('SELECT password_hash FROM users WHERE id = $1', [id]);
  if (!(await bcrypt.compare(current, user.password_hash))) throw new AppError(422, 'A senha atual está incorreta');
  // trocar a senha encerra as outras sessões
  await pool.query('UPDATE users SET password_hash = $2, token_version = token_version + 1, updated_at = now() WHERE id = $1', [id, await bcrypt.hash(next, 12)]);
}

export const logout = (id) => pool.query('UPDATE users SET token_version = token_version + 1 WHERE id = $1', [id]);
