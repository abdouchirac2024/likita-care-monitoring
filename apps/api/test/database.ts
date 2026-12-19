import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Pool } from 'pg';

/**
 * Integration tests run against a REAL PostgreSQL, in their own database: mocks would hide
 * exactly what we rely on — the unique constraints, the partial index and the transaction.
 */
const ADMIN_URL = process.env.DATABASE_URL ?? 'postgresql://starter:starter@localhost:5432/starter';
const TEST_DB = 'starter_test';
export const TEST_URL = ADMIN_URL.replace(/\/[^/]+$/, `/${TEST_DB}`);

export async function createTestDatabase(): Promise<Pool> {
  const admin = new Pool({ connectionString: ADMIN_URL, max: 1 });
  try {
    const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [TEST_DB]);
    if (!exists.rowCount) await admin.query(`CREATE DATABASE ${TEST_DB}`);
  } finally {
    await admin.end();
  }
  await promisify(execFile)(process.execPath, ['src/database/migrate.ts'], {
    env: { ...process.env, DATABASE_URL: TEST_URL },
  });
  return new Pool({ connectionString: TEST_URL, max: 4 });
}

/** Between tests: empty the data, keep the schema and the seeded monitors. */
export async function truncateData(pool: Pool): Promise<void> {
  await pool.query(
    'TRUNCATE alarm, vital_reading, rejected_message, sequence_gap, device_command RESTART IDENTITY',
  );
  await pool.query('UPDATE monitor SET last_sequence = NULL, last_seen_at = NULL');
}
