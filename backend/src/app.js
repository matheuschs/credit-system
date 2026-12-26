import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { isAllowedOrigin } from './utils/origin.js';
import express, { Router } from 'express';
import helmet from 'helmet';
import { corsMiddleware } from './config/cors.js';
import { env } from './config/env.js';
import { errorMiddleware } from './middlewares/error.middleware.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { usersRoutes } from './modules/users/users.routes.js';
import { customersRoutes } from './modules/customers/customers.routes.js';
import { suppliersRoutes } from './modules/suppliers/suppliers.routes.js';
import { productsRoutes } from './modules/products/products.routes.js';
import { stockRoutes } from './modules/stock/stock.routes.js';
import { cashRoutes } from './modules/cash/cash.routes.js';
import { accountsRoutes } from './modules/accounts/accounts.routes.js';
import { purchasesRoutes } from './modules/purchases/purchases.routes.js';
import { salesRoutes } from './modules/sales/sales.routes.js';
import { creditRoutes } from './modules/credit/credit.routes.js';
import { createImportRouter } from './modules/credit/import.routes.js';
import { expensesRoutes } from './modules/expenses/expenses.routes.js';
import { dashboardRoutes } from './modules/dashboard/dashboard.routes.js';

const api = Router();
api.use((req, res, next) => { req.id = randomUUID(); res.set('Cache-Control', 'no-store'); next(); });
api
  .use('/auth', authRoutes).use('/users', usersRoutes).use('/customers', customersRoutes)
  .use('/suppliers', suppliersRoutes).use('/products', productsRoutes).use('/stock', stockRoutes)
  .use('/cash', cashRoutes).use('/accounts', accountsRoutes).use('/purchases', purchasesRoutes)
  .use('/sales', salesRoutes).use('/credit', creditRoutes).use('/expenses', expensesRoutes)
  .use('/dashboard', dashboardRoutes);

export const app = express();
if (env.TRUST_PROXY) app.set('trust proxy', 1);
// defesa CSRF: rejeita escritas vindas de origem diferente da própria página ou de CORS_ORIGIN
app.use((req, res, next) => {
  const origin = req.get('Origin');
  if (origin && ['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method) && !isAllowedOrigin(req, origin)) {
    return res.status(403).json({ error: 'Origem não permitida' });
  }
  next();
});
// rota de importação por foto precisa de limite de corpo maior antes do parser global
const creditImport = createImportRouter();
app.use('/api/credit/import', helmet(), creditImport);
app.use('/credit/import', helmet(), creditImport);
app.use(helmet(), corsMiddleware, express.json({ limit: '100kb' }), api, Router().use('/api', api));
app.get('/healthz', (_req, res) => res.json({ ok: true }));
// em produção a própria API entrega as telas já compiladas (frontend/dist)
if (env.NODE_ENV === 'production') app.use(express.static(fileURLToPath(new URL('../../frontend/dist/', import.meta.url))));
app.use(errorMiddleware);
