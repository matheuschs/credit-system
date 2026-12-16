import { AppError } from '../../utils/AppError.js';
import { insert } from '../../utils/crud.js';

// única porta de alteração do estoque; chamar sempre dentro de uma transação
export async function moveStock(client, { productId, delta, type, reason, userId, purchaseItemId, saleItemId, reversalOfId }) {
  const { rows } = await client.query('SELECT stock_quantity FROM products WHERE id = $1 FOR UPDATE', [productId]);
  if (!rows[0]) throw new AppError(404, 'Produto não encontrado');
  const balance = rows[0].stock_quantity + delta;
  // só a venda pode deixar o saldo negativo; ajustes e cancelamentos de compra não
  if (balance < 0 && delta < 0 && type !== 'SALE') throw new AppError(422, 'Estoque insuficiente');
  await client.query('UPDATE products SET stock_quantity = $2, updated_at = now() WHERE id = $1', [productId, balance]);
  return insert(client, 'stock_movements', { product_id: productId, type, quantity_delta: delta, balance_after: balance, reason, user_id: userId, purchase_item_id: purchaseItemId, sale_item_id: saleItemId, reversal_of_id: reversalOfId });
}
