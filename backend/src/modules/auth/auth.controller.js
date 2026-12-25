import { env } from '../../config/env.js';
import { SESSION_COOKIE } from '../../middlewares/auth.middleware.js';
import * as service from './auth.service.js';

const cookie = { httpOnly: true, sameSite: env.COOKIE_SAMESITE, secure: env.COOKIE_SECURE, path: '/' };

export async function login(req, res) {
  const { token, user } = await service.login(req.body);
  res.cookie(SESSION_COOKIE(), token, { ...cookie, maxAge: 8 * 60 * 60 * 1000 }).json(user);
}

export async function logout(req, res) {
  await service.logout(req.user.id);
  res.clearCookie(SESSION_COOKIE(), cookie).status(204).end();
}

export async function changePassword(req, res) {
  await service.changePassword(req.user.id, req.body);
  res.clearCookie(SESSION_COOKIE(), cookie).status(204).end();
}

export const me = (req, res) => res.json({ ...req.user, store_timezone: env.STORE_TIMEZONE });
