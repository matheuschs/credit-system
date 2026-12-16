import { Router } from 'express';
import { authenticate, requireRole } from '../../middlewares/auth.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import * as controller from './users.controller.js';
import { createUserSchema, updateUserSchema } from './users.validation.js';

export const usersRoutes = Router()
  .use(authenticate, requireRole('ADMIN'))
  .get('/', controller.list)
  .post('/', validate(createUserSchema), controller.create)
  .patch('/:id', validate(updateUserSchema), controller.update);
