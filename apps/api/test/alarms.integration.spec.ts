import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Pool } from 'pg';
import { AlarmsRepository } from '../src/alarms/alarms.repository.js';
import { createTestDatabase, truncateData } from './database.js';

let pool: Pool;
let repository: AlarmsRepository;

const ALERT = '7c9e6679-7425-40de-944b-e07fc1f90ae7';

const insertAlarm = async (over: Record<string, unknown> = {}): Promise<void> => {
  await pool.query(
    `INSERT INTO alarm (alert_id, monitor_id, patient_id, type, severity, parameter, operator,
                        threshold, message, raised_at, raised_value)
     VALUES ($1, 'MON-001', 'PAT-0001', 'threshold', 'critical', 'spo2', 'lt', 90,
             'SpO2 86 % < 90 %', now() - interval '2 minutes', 86)`,
    [over['alertId'] ?? ALERT],
  );
};

beforeAll(async () => {
  pool = await createTestDatabase('alarms');
  repository = new AlarmsRepository(pool);
}, 60_000);

afterAll(async () => {
  await pool?.end();
});

beforeEach(async () => {
  await truncateData(pool);
});

describe('acknowledgement', () => {
  it('records who acknowledged, why, and leaves the alarm active', async () => {
    // Acknowledging silences the sound; the patient is still out of range.
    await insertAlarm();
    const alarm = (await repository.acknowledge(ALERT, {
      reason: 'patient-examined', by: 'H. Issa', comment: 'Patiente repositionnée',
    })) as Record<string, unknown>;

    expect(alarm['acknowledgedBy']).toBe('H. Issa');
    expect(alarm['ackReason']).toBe('patient-examined');
    expect(alarm['active']).toBe(true);
  });

  it('keeps the first author and reason when acknowledged twice', async () => {
    await insertAlarm();
    await repository.acknowledge(ALERT, { reason: 'patient-examined', by: 'H. Issa' });
    const again = (await repository.acknowledge(ALERT, {
      reason: 'false-alarm', by: 'A. Moussa',
    })) as Record<string, unknown>;

    expect(again['acknowledgedBy']).toBe('H. Issa');
    expect(again['ackReason']).toBe('patient-examined');
  });

  it('returns null for an unknown alarm, so the API can answer 404', async () => {
    expect(await repository.acknowledge('00000000-0000-4000-8000-000000000000', {
      reason: 'other', by: 'H. Issa',
    })).toBeNull();
  });

  it('refuses at database level an acknowledgement without a reason', async () => {
    // The mandatory reason is a CHECK constraint, not only a DTO rule.
    await insertAlarm();
    await expect(
      pool.query(`UPDATE alarm SET acknowledged_at = now(), acknowledged_by = 'X' WHERE alert_id = $1`, [ALERT]),
    ).rejects.toThrow();
  });

  it('lists active alarms before closed ones', async () => {
    // The partial unique index forbids two open alarms on the same condition, so the first
    // one is closed before the second is raised — exactly what happens in real life.
    await insertAlarm();
    await pool.query(`UPDATE alarm SET cleared_at = now() WHERE alert_id = $1`, [ALERT]);
    await insertAlarm({ alertId: '2c9e6679-7425-40de-944b-e07fc1f90ae7' });

    const { alarms, total } = await repository.list({ status: 'all', limit: 50, offset: 0 });
    expect(total).toBe(2);
    expect((alarms[0] as Record<string, unknown>)['active']).toBe(true);
  });
});
