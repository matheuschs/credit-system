import { app } from './app.js';
import { pool } from './config/database.js';
import { env } from './config/env.js';

const cleanup = () => pool.query("DELETE FROM idempotency_keys WHERE created_at < now() - interval '7 days'").catch(console.error);
cleanup();
setInterval(cleanup, 6 * 60 * 60 * 1000).unref();

app.listen(env.PORT, () => console.log(`Sistema em http://localhost:${env.PORT}`));
