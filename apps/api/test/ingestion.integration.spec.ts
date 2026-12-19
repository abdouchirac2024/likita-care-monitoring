import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Pool } from 'pg';
import { IngestionRepository } from '../src/ingestion/ingestion.repository.js';
import { IngestionService } from '../src/ingestion/ingestion.service.js';
import type { RealtimeGateway } from '../src/realtime/realtime.gateway.js';
import { createTestDatabase, truncateData } from './database.js';

let pool: Pool;
let service: IngestionService;
let emitted: Array<{ event: string; payload: unknown }>;

const gateway = {
  emit: (event: string, payload: unknown) => emitted.push({ event, payload }),
} as unknown as RealtimeGateway;

const vitals = (over: Record<string, unknown> = {}) =>
  Buffer.from(
    JSON.stringify({
      deviceId: 'MON-001',
      patientId: 'PAT-0001',
      sequence: 100,
      timestamp: '2026-12-19T10:00:00.000Z',
      scenario: 'normal',
      spo2: { value: 97, unit: '%' },
      temperature: { value: 36.8, unit: '°C' },
      ...over,
    }),
  );

const alert = (over: Record<string, unknown> = {}) =>
  Buffer.from(
    JSON.stringify({
      alertId: '4f8f5ce0-a03a-42c3-b322-23e9a6bb63d3',
      deviceId: 'MON-001',
      patientId: 'PAT-0001',
      timestamp: '2026-12-19T10:00:05.000Z',
      type: 'threshold',
      state: 'raised',
      severity: 'critical',
      parameter: 'spo2',
      operator: 'lt',
      threshold: 90,
      value: 86,
      message: 'SpO2 86 % < 90 %',
      ...over,
    }),
  );

const count = async (table: string): Promise<number> => {
  const { rows } = await pool.query(`SELECT count(*)::int AS n FROM ${table}`);
  return rows[0].n as number;
};

beforeAll(async () => {
  pool = await createTestDatabase('ingestion');
  service = new IngestionService(new IngestionRepository(pool), gateway);
}, 60_000);

afterAll(async () => {
  await pool?.end();
});

beforeEach(async () => {
  await truncateData(pool);
  emitted = [];
});

describe('vitals ingestion', () => {
  it('stores a message received twice exactly once', async () => {
    // THE requirement from the brief: at-least-once delivery must not create duplicates.
    const message = { topic: 'monitors/MON-001/vitals', payload: vitals() };

    await service.handle(message);
    await service.handle(message);

    expect(await count('vital_reading')).toBe(1);
    expect(await count('rejected_message')).toBe(0);
    // The second delivery must not re-emit either: the UI would show a phantom update.
    expect(emitted.filter((e) => e.event === 'reading.created')).toHaveLength(1);
  });

  it('keeps two readings that share a sequence but not a device timestamp', async () => {
    // The simulator restarts its sequence at 1: those are different measurements.
    await service.handle({ topic: 'monitors/MON-001/vitals', payload: vitals({ sequence: 1 }) });
    await service.handle({
      topic: 'monitors/MON-001/vitals',
      payload: vitals({ sequence: 1, timestamp: '2026-12-19T11:00:00.000Z' }),
    });
    expect(await count('vital_reading')).toBe(2);
  });

  it('stores a disconnected probe as null, never as zero', async () => {
    await service.handle({ topic: 'monitors/MON-001/vitals', payload: vitals({ spo2: null }) });
    const { rows } = await pool.query('SELECT spo2, temperature FROM vital_reading');
    expect(rows[0].spo2).toBeNull();
    expect(rows[0].temperature).toBe(36.8);
  });

  it('keeps an unreadable payload instead of dropping it, and does not block', async () => {
    await service.handle({ topic: 'monitors/MON-001/vitals', payload: Buffer.from('{"nope"') });
    const { rows } = await pool.query('SELECT topic, reason, payload FROM rejected_message');
    expect(rows).toHaveLength(1);
    expect(rows[0].reason).toBe('INVALID_PAYLOAD');
    // Stored byte for byte, so the message can be replayed or diagnosed later.
    expect(Buffer.from(rows[0].payload).toString()).toBe('{"nope"');
    expect(await count('vital_reading')).toBe(0);
  });

  it('rejects a payload whose deviceId contradicts its topic', async () => {
    await service.handle({
      topic: 'monitors/MON-001/vitals',
      payload: vitals({ deviceId: 'MON-002' }),
    });
    const { rows } = await pool.query('SELECT reason FROM rejected_message');
    expect(rows[0].reason).toBe('TOPIC_PAYLOAD_MISMATCH');
  });

  it('rejects an unknown monitor rather than inventing a patient', async () => {
    await service.handle({
      topic: 'monitors/MON-404/vitals',
      payload: vitals({ deviceId: 'MON-404' }),
    });
    const { rows } = await pool.query('SELECT reason FROM rejected_message');
    expect(rows[0].reason).toBe('UNKNOWN_MONITOR');
    expect(await count('vital_reading')).toBe(0);
  });

  it('records what the broker never delivered, and ignores a redelivery', async () => {
    await service.handle({ topic: 'monitors/MON-001/vitals', payload: vitals({ sequence: 10 }) });
    await service.handle({
      topic: 'monitors/MON-001/vitals',
      payload: vitals({ sequence: 21, timestamp: '2026-12-19T10:00:02.200Z' }),
    });

    const { rows } = await pool.query('SELECT from_sequence, to_sequence, missing_count FROM sequence_gap');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ from_sequence: 11, to_sequence: 20, missing_count: 10 });

    // Replaying an older message must not invent a second gap.
    await service.handle({ topic: 'monitors/MON-001/vitals', payload: vitals({ sequence: 10 }) });
    expect(await count('sequence_gap')).toBe(1);
  });
});

describe('alert ingestion', () => {
  it('completes the same alarm when cleared arrives, without creating a second row', async () => {
    await service.handle({ topic: 'monitors/MON-001/alerts', payload: alert() });
    await service.handle({
      topic: 'monitors/MON-001/alerts',
      payload: alert({ state: 'cleared', value: 92, timestamp: '2026-12-19T10:01:00.000Z' }),
    });

    const { rows } = await pool.query('SELECT raised_at, cleared_at, cleared_value FROM alarm');
    expect(rows).toHaveLength(1);
    expect(rows[0].cleared_at).not.toBeNull();
    expect(rows[0].cleared_value).toBe(92);
  });

  it('ignores a raised message received twice', async () => {
    await service.handle({ topic: 'monitors/MON-001/alerts', payload: alert() });
    await service.handle({ topic: 'monitors/MON-001/alerts', payload: alert() });
    expect(await count('alarm')).toBe(1);
  });

  it('ignores a cleared message received twice and keeps the first end time', async () => {
    await service.handle({ topic: 'monitors/MON-001/alerts', payload: alert() });
    const cleared = alert({ state: 'cleared', value: 92, timestamp: '2026-12-19T10:01:00.000Z' });
    await service.handle({ topic: 'monitors/MON-001/alerts', payload: cleared });
    const first = (await pool.query('SELECT cleared_at FROM alarm')).rows[0].cleared_at;

    await service.handle({
      topic: 'monitors/MON-001/alerts',
      payload: alert({ state: 'cleared', value: 95, timestamp: '2026-12-19T10:05:00.000Z' }),
    });
    const after = (await pool.query('SELECT cleared_at, cleared_value FROM alarm')).rows[0];
    expect(after.cleared_at).toEqual(first);
    expect(after.cleared_value).toBe(92);
  });

  it('lets a new alarm supersede one left open by a previous simulator run', async () => {
    // Regression: the simulator restarts with fresh alertIds and never sends `cleared` for
    // the old ones. The partial unique index then refused the new row, the consumer retried
    // it forever, and the whole queue — vitals included — stopped moving.
    await service.handle({ topic: 'monitors/MON-001/alerts', payload: alert() });
    await service.handle({
      topic: 'monitors/MON-001/alerts',
      payload: alert({
        alertId: '9d1b2c3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e',
        timestamp: '2026-12-19T10:30:00.000Z',
      }),
    });

    const { rows } = await pool.query('SELECT alert_id, cleared_at FROM alarm ORDER BY raised_at');
    expect(rows).toHaveLength(2);
    expect(rows[0].cleared_at).not.toBeNull(); // the orphan was closed
    expect(rows[1].cleared_at).toBeNull(); // the new one is the open one
    expect(await count('rejected_message')).toBe(0);
  });

  it('keeps aside an alert the database refuses instead of retrying it forever', async () => {
    // A permanent data error must never block the single consumer.
    const broken = alert({ severity: 'critical', parameter: 'spo2' });
    await pool.query(
      `INSERT INTO alarm (alert_id, monitor_id, patient_id, type, severity, parameter, operator,
                          message, raised_at)
       VALUES ('11111111-1111-4111-8111-111111111111', 'MON-001', 'PAT-0001', 'threshold',
               'critical', 'spo2', 'lt', 'blocker', now())`,
    );
    await pool.query(`ALTER TABLE alarm ADD CONSTRAINT tmp_reject CHECK (message <> 'SpO2 86 % < 90 %')`);
    try {
      await expect(service.handle({ topic: 'monitors/MON-001/alerts', payload: broken })).resolves.toBeUndefined();
      const { rows } = await pool.query('SELECT reason FROM rejected_message');
      expect(rows[0].reason).toMatch(/^DATABASE_REFUSED_23/);
    } finally {
      await pool.query('ALTER TABLE alarm DROP CONSTRAINT tmp_reject');
    }
  });

  it('allows only one open alarm per monitor and condition', async () => {
    await service.handle({ topic: 'monitors/MON-001/alerts', payload: alert() });
    await expect(
      pool.query(
        `INSERT INTO alarm (alert_id, monitor_id, patient_id, type, severity, parameter, operator,
                            message, raised_at)
         VALUES (gen_random_uuid(), 'MON-001', 'PAT-0001', 'threshold', 'critical', 'spo2', 'lt',
                 'duplicate', now())`,
      ),
    ).rejects.toThrow();
  });
});
