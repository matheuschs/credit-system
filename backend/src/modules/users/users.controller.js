import { AppError } from '../../utils/AppError.js';
import * as service from './users.service.js';

export const list = async (req, res) => res.json(await service.listUsers());
export const create = async (req, res) => res.status(201).json(await service.createUser(req.body));
export async function update(req, res) {
  if (!/^\d{1,15}$/.test(req.params.id)) throw new AppError(404, 'Usuário não encontrado');
  res.json(await service.updateUser(req.params.id, req.body, req.user.id));
}
