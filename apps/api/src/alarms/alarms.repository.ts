import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/database.module.js';
import type { AcknowledgeBody, AlarmListQuery } from './alarms.dto.js';

@Injectable()
export class AlarmsRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async list(query: AlarmListQuery): Promise<{ alarms: unknown[]; total: number }> {
    const where: string[] = [];
    const params: unknown[] = [];
    if (query.status === 'active') where.push('a.cleared_at IS NULL');
    if (query.status === 'critical') where.push("a.severity = 'critical'");
    if (query.status === 'technical') where.push("a.type = 'technical'");
    if (query.monitorId) {
      params.push(query.monitorId);
      where.push(`a.monitor_id = $${params.length}`);
    }
    const filter = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const totalResult = await this.pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM alarm a ${filter}`,
      params,
    );
    const { rows } = await this.pool.query(
      `SELECT a.*, p.bed_label, p.display_name,
              EXTRACT(EPOCH FROM (COALESCE(a.cleared_at, now()) - a.raised_at))::int AS duration_seconds
         FROM alarm a JOIN patient p ON p.id = a.patient_id
         ${filter}
        ORDER BY a.cleared_at IS NULL DESC, a.raised_at DESC
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, query.limit, query.offset],
    );
    return { alarms: rows.map(toAlarm), total: totalResult.rows[0]?.count ?? 0 };
  }

  /**
   * Acknowledging is idempotent: a second call keeps the first author and timestamp.
   * The WHERE clause enforces that, so two caregivers clicking at once cannot overwrite
   * each other.
   */
  async acknowledge(alertId: string, body: AcknowledgeBody): Promise<unknown | null> {
    const { rows } = await this.pool.query(
      `UPDATE alarm
          SET acknowledged_at = now(), acknowledged_by = $2, ack_reason = $3, ack_comment = $4
        WHERE alert_id = $1 AND acknowledged_at IS NULL
        RETURNING *`,
      [alertId, body.by, body.reason, body.comment ?? null],
    );
    if (rows[0]) return toAlarm(rows[0]);
    const existing = await this.pool.query('SELECT * FROM alarm WHERE alert_id = $1', [alertId]);
    return existing.rows[0] ? toAlarm(existing.rows[0]) : null;
  }
}

function toAlarm(r: Record<string, unknown>): unknown {
  const iso = (v: unknown): string | null => (v ? new Date(v as string).toISOString() : null);
  return {
    alertId: r.alert_id,
    monitorId: r.monitor_id,
    patientId: r.patient_id,
    bedLabel: r.bed_label ?? null,
    type: r.type,
    severity: r.severity,
    parameter: r.parameter,
    operator: r.operator,
    threshold: r.threshold,
    message: r.message,
    raisedAt: iso(r.raised_at),
    raisedValue: r.raised_value,
    clearedAt: iso(r.cleared_at),
    clearedValue: r.cleared_value,
    acknowledgedAt: iso(r.acknowledged_at),
    acknowledgedBy: r.acknowledged_by,
    ackReason: r.ack_reason,
    ackComment: r.ack_comment,
    source: r.source,
    durationSeconds: r.duration_seconds ?? null,
    active: r.cleared_at === null,
  };
}
