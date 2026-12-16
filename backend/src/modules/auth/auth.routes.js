import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { authenticate } from '../../middlewares/auth.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import * as controller from './auth.controller.js';
import { loginSchema, passwordSchema } from './auth.validation.js';

const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, skipSuccessfulRequests: true, message: { error: 'Muitas tentativas. Aguarde 15 minutos' } });

export const authRoutes = Router()
  .post('/login', limiter, validate(loginSchema), controller.login)
  .post('/logout', authenticate, controller.logout)
  .get('/me', authenticate, controller.me)
  .post('/password', authenticate, validate(passwordSchema), controller.changePassword);
