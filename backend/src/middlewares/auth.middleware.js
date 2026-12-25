import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { pool } from '../config/database.js';
import { AppError } from '../utils/AppError.js';

export const COOKIE = 'session';
export const SESSION_COOKIE = () => (env.COOKIE_SECURE ? '__Host-session' : 'session');

export async function authenticate(req, res, next) {
  const name = SESSION_COOKIE();
  const cookies = String(req.headers.cookie ?? '').split(';').map((c) => c.trim());
  const token = (cookies.find((c) => c.startsWith(`${name}=`)) ?? cookies.find((c) => c.startsWith(`${COOKIE}=`)))?.split('=').slice(1).join('=');
  let payload;
  try {
    payload = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    throw new AppError(401, 'Faça login para continuar');
  }
  // consulta o banco para que logout, inativação e troca de perfil valham na hora
  const { rows } = await pool.query(
    'SELECT id, name, email, role FROM users WHERE id = $1 AND token_version = $2 AND active',
    [payload.sub, payload.version],
  );
  if (!rows[0]) throw new AppError(401, 'Sessão encerrada. Faça login novamente');
  req.user = rows[0];
  next();
}

export const requireRole = (role) => (req, res, next) => {
  if (req.user.role !== role) throw new AppError(403, 'Seu perfil não permite esta ação');
  next();
};
