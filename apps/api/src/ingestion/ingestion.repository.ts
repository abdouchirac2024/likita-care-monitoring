import { Inject, Injectable } from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';
import { PG_POOL } from '../database/database.module.js';
import type { AlertPayload, VitalsPayload } from './messages.js';

export interface StoredReading {
  id: number;
  monitorId: string;
  patientId: string;
  sequence: number;
  measuredAt: string;
  receivedAt: string;
  spo2: number | null;
  temperature: number | null;
  scenario: string | null;
}

export interface DetectedGap {
  monitorId: string;
  fromSequence: number;
  toSequence: number;
  missingCount: number;
}

export interface StoredAlarm {
  alertId: string;
  monitorId: string;
  patientId: string;
  state: 'raised' | 'cleared';
}

@Injectable()
export class IngestionRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  /** Short transaction, no network call inside. Releases a broken connection rather than reusing it. */
  async inTransaction<T>(work: (tx: PoolClient) => Promise<T>): Promise<T> {
    const tx = await this.pool.connect();
    let lost: Error | undefined;
    const onLost = (error: Error): void => {
      lost = error;
    };
    tx.on('error', onLost);
    try {
      await tx.query('BEGIN');
      const result = await work(tx);
      await tx.query('COMMIT');
      return result;
    } catch (error) {
      await tx.query('ROLLBACK').catch((rollbackError: Error) => {
        lost ??= rollbackError;
      });
      throw error;
    } finally {
      tx.off('error', onLost);
      tx.release(lost);
    }
  }

  async reject(topic: string, payload: Buffer, reason: string): Promise<void> {
    await this.pool.query(
      'INSERT INTO rejected_message (topic, payload, reason) VALUES ($1, $2, $3)',
      [topic, payload, reason],
    );
  }

  /** Locks the monitor row and returns the last sequence seen, or null for an unknown monitor. */
  async lockMonitor(
    tx: PoolClient,
    monitorId: string,
  ): Promise<{ patientId: string; lastSequence: number | null } | null> {
    const result = await tx.query<{ patient_id: string; last_sequence: number | null }>(
      'SELECT patient_id, last_sequence FROM monitor WHERE id = $1 FOR UPDATE',
      [monitorId],
    );
    const row = result.rows[0];
    return row ? { patientId: row.patient_id, lastSequence: row.last_sequence } : null;
  }

  /** Returns null when the row already existed: a redelivery changes nothing. */
  async insertReading(
    tx: PoolClient,
    monitorId: string,
    patientId: string,
    payload: VitalsPayload,
    measuredAt: Date,
  ): Promise<StoredReading | null> {
    const result = await tx.query<{
      id: number;
      received_at: string;
    }>(
      `INSERT INTO vital_reading (monitor_id, patient_id, sequence, measured_at, scenario, spo2, temperature)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT ON CONSTRAINT vital_reading_dedup DO NOTHING
       RETURNING id, received_at`,
      [
        monitorId,
        patientId,
        payload.sequence,
        measuredAt,
        payload.scenario ?? null,
        payload.spo2?.value ?? null,
        payload.temperature?.value ?? null,
      ],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      monitorId,
      patientId,
      sequence: payload.sequence,
      measuredAt: measuredAt.toISOString(),
      receivedAt: new Date(row.received_at).toISOString(),
      spo2: payload.spo2?.value ?? null,
      temperature: payload.temperature?.value ?? null,
      scenario: payload.scenario ?? null,
    };
  }

  async touchMonitor(
    tx: PoolClient,
    monitorId: string,
    sequence: number,
    scenario: string | null,
    seenAt: Date,
  ): Promise<void> {
    await tx.query(
      `UPDATE monitor
          SET last_seen_at = $2,
              scenario = COALESCE($3, scenario),
              -- never move backwards: a redelivery or a simulator restart must not rewind it
              last_sequence = GREATEST(COALESCE(last_sequence, 0), $4)
        WHERE id = $1`,
      [monitorId, seenAt, scenario, sequence],
    );
  }

  async recordGap(tx: PoolClient, gap: DetectedGap): Promise<void> {
    await tx.query(
      `INSERT INTO sequence_gap (monitor_id, from_sequence, to_sequence, missing_count)
       VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
      [gap.monitorId, gap.fromSequence, gap.toSequence, gap.missingCount],
    );
  }

  /**
   * One alarm, two messages (`raised` then `cleared`) sharing an alertId.
   * The upsert makes both idempotent and tolerates `cleared` arriving first.
   */
  async upsertAlarm(
    tx: PoolClient,
    monitorId: string,
    patientId: string,
    payload: AlertPayload,
    at: Date,
  ): Promise<boolean> {
    const cleared = payload.state === 'cleared';

    if (!cleared) {
      // The simulator keeps at most one active alarm per condition, so a new `raised` means
      // the previous one ended. Its `cleared` may never have reached us (simulator restart,
      // broker drop), and the partial unique index refuses two open rows — which would block
      // the queue forever. Close whatever is still open on this condition first.
      await tx.query(
        `UPDATE alarm SET cleared_at = $4
          WHERE monitor_id = $1 AND parameter = $2 AND COALESCE(operator, 'none') = $3
            AND cleared_at IS NULL AND alert_id <> $5`,
        [monitorId, payload.parameter, payload.operator ?? 'none', at, payload.alertId],
      );
    }

    const result = await tx.query(
      `INSERT INTO alarm (alert_id, monitor_id, patient_id, type, severity, parameter, operator,
                          threshold, message, raised_at, raised_value, cleared_at, cleared_value)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       ON CONFLICT (alert_id) DO UPDATE
         SET cleared_at    = COALESCE(alarm.cleared_at, EXCLUDED.cleared_at),
             cleared_value = COALESCE(alarm.cleared_value, EXCLUDED.cleared_value)
       WHERE alarm.cleared_at IS NULL AND EXCLUDED.cleared_at IS NOT NULL`,
      [
        payload.alertId,
        monitorId,
        patientId,
        payload.type,
        payload.severity,
        payload.parameter,
        payload.operator ?? null,
        payload.threshold ?? null,
        payload.message,
        at, // when `cleared` arrives first, it also dates the start: documented limit
        cleared ? null : payload.value,
        cleared ? at : null,
        cleared ? payload.value : null,
      ],
    );
    return (result.rowCount ?? 0) > 0;
  }
}
