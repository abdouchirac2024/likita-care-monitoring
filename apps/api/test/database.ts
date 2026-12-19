import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Pool } from 'pg';

/**
 * Integration tests run against a REAL PostgreSQL, in their own database: mocks would hide
 * exactly what we rely on — the unique constraints, the partial index and the transaction.
 */
const ADMIN_URL = process.env.DATABASE_URL ?? 'postgresql://starter:starter@localhost:5432/starter';

/**
 * One database per spec file: vitest runs files in parallel, and a shared database would let
 * one file's TRUNCATE wipe rows another file had just inserted. `name` must be a plain
 * identifier — it is interpolated into CREATE DATABASE, which takes no parameters.
 */
export async function createTestDatabase(name: string): Promise<Pool> {
  if (!/^[a-z][a-z0-9_]{0,40}$/.test(name)) throw new Error(`invalid test database name: ${name}`);
  const database = `starter_test_${name}`;
  const url = ADMIN_URL.replace(/\/[^/]+$/, `/${database}`);

  const admin = new Pool({ connectionString: ADMIN_URL, max: 1 });
  try {
    const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [database]);
    if (!exists.rowCount) await admin.query(`CREATE DATABASE ${database}`);
  } finally {
    await admin.end();
  }
  await promisify(execFile)(process.execPath, ['src/database/migrate.ts'], {
    env: { ...process.env, DATABASE_URL: url },
  });
  return new Pool({ connectionString: url, max: 4 });
}

/** Between tests: empty the data, keep the schema and the seeded monitors. */
export async function truncateData(pool: Pool): Promise<void> {
  await pool.query(
    'TRUNCATE alarm, vital_reading, rejected_message, sequence_gap, device_command RESTART IDENTITY',
  );
  await pool.query('UPDATE monitor SET last_sequence = NULL, last_seen_at = NULL');
}
