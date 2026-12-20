import { readdir, readFile } from 'node:fs/promises';
import pg from 'pg';
import { env } from '../config/env.js';

// as migrations usam trava de sessão: precisam da conexão direta, não da que passa pelo pooler
const pool = new pg.Pool({ connectionString: env.DATABASE_URL_UNPOOLED ?? env.DATABASE_URL, max: 1 });

const dir = new URL('./migrations/', import.meta.url);
const client = await pool.connect();
try {
  // trava para duas execuções simultâneas não aplicarem o mesmo arquivo
  await client.query('SELECT pg_advisory_lock(1)');
  await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
  for (const name of (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()) {
    const done = await client.query('SELECT 1 FROM schema_migrations WHERE name = $1', [name]);
    if (done.rowCount) continue;
    await client.query('BEGIN');
    try {
      await client.query(await readFile(new URL(name, dir), 'utf8'));
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
      await client.query('COMMIT');
      console.log('aplicada:', name);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  }
} finally {
  client.release(true);
  await pool.end();
}
