/**
 * Forward-only migrations. Runs before the API starts, as its own process:
 *   npm run migrate -w @starter/api
 * Standalone on purpose — no import from the Nest app, so it works on an empty database.
 */
import { readdir, readFile } from 'node:fs/promises';
import { Pool } from 'pg';

const DIR = new URL('../../migrations/', import.meta.url);

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required to run migrations.');

const pool = new Pool({ connectionString: url, max: 1 });
try {
  await pool.query(`CREATE TABLE IF NOT EXISTS schema_migration (
    name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
  const files = (await readdir(DIR)).filter((f) => f.endsWith('.sql')).sort();
  for (const name of files) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // Two migrate processes at once: the loser waits here, then sees the row and skips.
      await client.query('LOCK TABLE schema_migration IN EXCLUSIVE MODE');
      const done = await client.query('SELECT 1 FROM schema_migration WHERE name = $1', [name]);
      if (done.rowCount) {
        await client.query('COMMIT');
        console.log(`  = ${name}`);
        continue;
      }
      await client.query(await readFile(new URL(name, DIR), 'utf8'));
      await client.query('INSERT INTO schema_migration (name) VALUES ($1)', [name]);
      await client.query('COMMIT');
      console.log(`  + ${name}`);
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
  console.log('Migrations up to date.');
} finally {
  await pool.end();
}
