/**
 * Measures what each failure actually costs, and checks one invariant:
 *
 *   Over any window of sequence numbers, every message a monitor produced is either stored
 *   in `vital_reading` or recorded in `sequence_gap`. Nothing disappears unnoticed, and
 *   nothing is stored twice.
 *
 * Two failures are exercised, because they behave very differently:
 *   A. PostgreSQL stops. The MQTT connection stays open, the consumer simply stops reading
 *      and acknowledges nothing, so the broker holds the messages in the socket and replays
 *      them in order on recovery. Expected cost: zero.
 *   B. The broker restarts. It keeps neither session nor queue, so whatever was published
 *      while we were disconnected is gone — and must show up in `sequence_gap`.
 *
 * Usage: docker compose up -d, npm run dev in another terminal, then
 *        npm run chaos-test
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import pg from 'pg';

const run = promisify(execFile);
const DB = process.env.DATABASE_URL ?? 'postgresql://starter:starter@localhost:5432/starter';
const API = process.env.API_URL ?? 'http://localhost:3000';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const step = (text) => console.log(`\n▶ ${text}`);
const pool = new pg.Pool({ connectionString: DB });
// The script's own connections drop when we stop PostgreSQL: unhandled, that would crash
// the test before it can report anything.
pool.on('error', () => undefined);

/**
 * Sequence of the most recently stored reading per monitor — the edge of the window we are
 * about to measure. Not max(sequence): the simulator restarts its counter at 1, after which
 * the maximum would stay frozen at the old high-water mark forever.
 */
const marks = async () => {
  const { rows } = await pool.query(
    `SELECT DISTINCT ON (monitor_id) monitor_id, sequence::int AS hi, id::bigint AS row_id
       FROM vital_reading ORDER BY monitor_id, id DESC`,
  );
  return new Map(rows.map((r) => [r.monitor_id, { hi: r.hi, rowId: Number(r.row_id) }]));
};

/** Within (from, to], how many sequences are stored, duplicated, or recorded as missing. */
const audit = async (from, to) => {
  const results = [];
  for (const [monitorId, end] of to) {
    const start = from.get(monitorId);
    if (start === undefined || end.hi <= start.hi) continue;
    const { hi } = end;
    const lo = start.hi;
    // Bounded by insertion id as well as by sequence: the simulator restarts its counter,
    // so the same sequence number can legitimately exist for an earlier run.
    const { rows } = await pool.query(
      `SELECT count(*)::int AS rows, count(DISTINCT sequence)::int AS distinct_sequences
         FROM vital_reading
        WHERE monitor_id = $1 AND id > $4 AND sequence > $2 AND sequence <= $3`,
      [monitorId, lo, hi, start.rowId],
    );
    const gap = await pool.query(
      `SELECT COALESCE(sum(missing_count), 0)::int AS missing FROM sequence_gap
        WHERE monitor_id = $1 AND from_sequence > $2 AND to_sequence <= $3`,
      [monitorId, lo, hi],
    );
    const span = hi - lo;
    const stored = rows[0].distinct_sequences;
    const missing = gap.rows[0].missing;
    results.push({
      monitorId,
      span,
      stored,
      duplicates: rows[0].rows - stored,
      missing,
      unaccounted: span - stored - missing,
    });
  }
  return results;
};

const report = (title, rows) => {
  console.log(`\n  ${title}`);
  console.log('  monitor   | produced | stored | duplicates | detected missing | unaccounted');
  console.log('  ----------|----------|--------|------------|------------------|------------');
  for (const r of rows) {
    console.log(
      `  ${r.monitorId} |   ${String(r.span).padStart(6)} | ${String(r.stored).padStart(6)} |` +
        `      ${String(r.duplicates).padStart(5)} |            ${String(r.missing).padStart(5)} |` +
        `      ${String(r.unaccounted).padStart(5)}`,
    );
  }
  const bad = rows.filter((r) => r.duplicates !== 0 || r.unaccounted !== 0);
  return bad.length === 0;
};

const ready = async () => {
  try {
    return (await fetch(`${API}/api/health/ready`, { signal: AbortSignal.timeout(2000) })).ok;
  } catch {
    return false;
  }
};

const waitReady = async (seconds) => {
  for (let i = 0; i < seconds; i++) {
    if (await ready()) return true;
    await wait(1000);
  }
  return false;
};

try {
  if (!(await ready())) {
    console.error('The API is not ready. Run `docker compose up -d` and `npm run dev` first.');
    process.exit(2);
  }

  step('A. stop PostgreSQL for 15 s while the monitors keep publishing');
  const beforeDb = await marks();
  await wait(3000);
  await run('docker', ['compose', 'stop', 'db']);
  await wait(15_000);
  await run('docker', ['compose', 'start', 'db']);
  console.log('  PostgreSQL restarted, waiting for the backlog to drain…');
  await waitReady(90);
  await wait(20_000);
  const afterDb = await marks();
  const okDb = report('A · PostgreSQL stopped 15 s', await audit(beforeDb, afterDb));

  step('B. freeze the broker for 15 s (docker pause) while the monitors keep publishing');
  // `pause` rather than `restart`: it cuts the connection without resetting the simulator's
  // sequence counter, which is what makes the window measurable at all.
  const beforeBroker = await marks();
  await wait(3000);
  await run('docker', ['compose', 'pause', 'simulator']);
  await wait(15_000);
  await run('docker', ['compose', 'unpause', 'simulator']);
  console.log('  broker back, waiting for the API to resubscribe…');
  await waitReady(90);
  await wait(20_000);
  const afterBroker = await marks();
  const okBroker = report('B · broker frozen 15 s', await audit(beforeBroker, afterBroker));

  const rejected = await pool.query(
    'SELECT reason, count(*)::int AS n FROM rejected_message GROUP BY reason',
  );
  console.log(
    `\n  rejected messages kept aside: ${rejected.rows.map((r) => `${r.n} ${r.reason}`).join(', ') || 'none'}`,
  );
  console.log(`  API ready after both outages: ${await ready()}`);

  const pass = okDb && okBroker;
  console.log(
    pass
      ? '\n✅ No duplicate, and every message not stored is accounted for in sequence_gap.'
      : '\n❌ Some messages are unaccounted for, or were stored twice.',
  );
  process.exit(pass ? 0 : 1);
} finally {
  await pool.end();
}
