import { Router } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { authenticate } from '../../middlewares/auth.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import * as controller from './auth.controller.js';
import { loginSchema, passwordSchema } from './auth.validation.js';

const message = { error: 'Muitas tentativas. Aguarde 15 minutos' };
const ipLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, skipSuccessfulRequests: true, message });
const accountLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 10, skipSuccessfulRequests: true, message,
  keyGenerator: (req) => (typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase().slice(0, 254) : ''),
});
const passwordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 10, skipSuccessfulRequests: true, message,
  keyGenerator: (req) => `${ipKeyGenerator(req.ip)}:${req.user?.id}`,
});

export const authRoutes = Router()
  .post('/login', ipLimiter, accountLimiter, validate(loginSchema), controller.login)
  .post('/logout', authenticate, controller.logout)
  .get('/me', authenticate, controller.me)
  .post('/password', authenticate, validate(passwordSchema), passwordLimiter, controller.changePassword);
