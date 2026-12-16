import { z } from 'zod';
import { crud, insert } from '../../utils/crud.js';
import { money, optional, required } from '../../utils/fields.js';
import { transaction } from '../../utils/transaction.js';
import { moveStock } from '../stock/stock.service.js';

const schema = z.object({ code: optional(50), name: required(150), description: optional(1000), cost_price: money, sale_price: money });
const initial = z.coerce.number().int('Use peças inteiras').min(0).max(1000000);

const create = (req) => transaction(async (client) => {
  const quantity = initial.parse(req.body.initial_quantity ?? 0);
  const product = await insert(client, 'products', schema.parse(req.body));
  if (quantity) await moveStock(client, { productId: product.id, delta: quantity, type: 'INITIAL', userId: req.user.id });
  return { ...product, stock_quantity: quantity };
});

export const productsRoutes = crud({
  table: 'products', schema, create, nameColumn: 'name', searchColumns: ['name', 'code'],
  adminWrites: true, adminColumns: ['cost_price'],
});
