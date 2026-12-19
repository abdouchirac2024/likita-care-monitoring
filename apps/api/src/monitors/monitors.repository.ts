import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/database.module.js';

export interface MonitorSummary {
  monitorId: string;
  patientId: string;
  bedLabel: string;
  displayName: string;
  ageYears: number | null;
  gestationalWeeks: number | null;
  parity: string | null;
  midwife: string | null;
  admittedAt: string | null;
  scenario: string | null;
  running: boolean;
  spo2Enabled: boolean;
  temperatureEnabled: boolean;
  thresholds: Array<{ parameter: string; operator: string; value: number }>;
  lastSeenAt: string | null;
  lastSequence: number | null;
  spo2: number | null;
  temperature: number | null;
  measuredAt: string | null;
  activeAlarms: number;
  activeCriticalAlarms: number;
  missingMessages: number;
  sparkSpo2: number[];
  sparkTemperature: number[];
}

export interface ReadingRow {
  sequence: number;
  measuredAt: string;
  spo2: number | null;
  temperature: number | null;
}

@Injectable()
export class MonitorsRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  /**
   * Latest reading per monitor via DISTINCT ON, ordered by the DEVICE clock.
   * Ordering by `id` would be wrong: after an outage the broker replays its backlog, so rows
   * are inserted out of chronological order and `id` would surface a stale value as current.
   */
  async listMonitors(): Promise<MonitorSummary[]> {
    const { rows } = await this.pool.query(
      `WITH latest AS (
         SELECT DISTINCT ON (monitor_id) monitor_id, sequence, measured_at, spo2, temperature
           FROM vital_reading
          ORDER BY monitor_id, measured_at DESC, id DESC
       ), alarms AS (
         SELECT monitor_id,
                count(*)::int AS active,
                count(*) FILTER (WHERE severity = 'critical')::int AS critical
           FROM alarm WHERE cleared_at IS NULL GROUP BY monitor_id
       ), spark AS (
         -- Last 40 readings per monitor, so a card shows a trend immediately on load
         -- instead of waiting a minute for WebSocket events to fill it.
         SELECT monitor_id,
                array_agg(spo2 ORDER BY measured_at) FILTER (WHERE spo2 IS NOT NULL) AS spo2,
                array_agg(temperature ORDER BY measured_at) FILTER (WHERE temperature IS NOT NULL) AS temperature
           FROM (
             SELECT monitor_id, measured_at, spo2, temperature,
                    row_number() OVER (PARTITION BY monitor_id ORDER BY measured_at DESC, id DESC) AS rank
               FROM vital_reading
              WHERE measured_at > now() - interval '2 minutes'
           ) recent
          WHERE rank <= 40
          GROUP BY monitor_id
       ), gaps AS (
         SELECT monitor_id, COALESCE(sum(missing_count), 0)::int AS missing
           FROM sequence_gap GROUP BY monitor_id
       )
       SELECT m.id, m.patient_id, m.scenario, m.running, m.spo2_enabled, m.temperature_enabled,
              m.thresholds, m.last_seen_at, m.last_sequence,
              p.bed_label, p.display_name, p.age_years, p.gestational_weeks, p.parity,
              p.midwife, p.admitted_at,
              l.spo2, l.temperature, l.measured_at,
              COALESCE(a.active, 0) AS active_alarms,
              COALESCE(a.critical, 0) AS critical_alarms,
              COALESCE(g.missing, 0) AS missing_messages,
              COALESCE(sp.spo2, '{}') AS spark_spo2,
              COALESCE(sp.temperature, '{}') AS spark_temperature
         FROM monitor m
         JOIN patient p ON p.id = m.patient_id
         LEFT JOIN latest l ON l.monitor_id = m.id
         LEFT JOIN alarms a ON a.monitor_id = m.id
         LEFT JOIN gaps   g ON g.monitor_id = m.id
         LEFT JOIN spark  sp ON sp.monitor_id = m.id
        ORDER BY m.id`,
    );
    return rows.map((r) => ({
      monitorId: r.id,
      patientId: r.patient_id,
      bedLabel: r.bed_label,
      displayName: r.display_name,
      ageYears: r.age_years,
      gestationalWeeks: r.gestational_weeks,
      parity: r.parity,
      midwife: r.midwife,
      admittedAt: r.admitted_at ? new Date(r.admitted_at).toISOString() : null,
      scenario: r.scenario,
      running: r.running,
      spo2Enabled: r.spo2_enabled,
      temperatureEnabled: r.temperature_enabled,
      thresholds: r.thresholds ?? [],
      lastSeenAt: r.last_seen_at ? new Date(r.last_seen_at).toISOString() : null,
      lastSequence: r.last_sequence,
      spo2: r.spo2,
      temperature: r.temperature,
      measuredAt: r.measured_at ? new Date(r.measured_at).toISOString() : null,
      activeAlarms: r.active_alarms,
      activeCriticalAlarms: r.critical_alarms,
      missingMessages: r.missing_messages,
      sparkSpo2: (r.spark_spo2 ?? []).map(Number),
      sparkTemperature: (r.spark_temperature ?? []).map(Number),
    }));
  }

  async exists(monitorId: string): Promise<boolean> {
    const { rowCount } = await this.pool.query('SELECT 1 FROM monitor WHERE id = $1', [monitorId]);
    return rowCount === 1;
  }

  /**
   * History over a window. Always bounded: a time range AND a row cap, so a wide range can
   * never pull the whole table into memory.
   */
  async history(
    monitorId: string,
    from: Date,
    to: Date,
    limit: number,
    cursor: string | null,
  ): Promise<{ rows: ReadingRow[]; nextCursor: string | null }> {
    const { rows } = await this.pool.query(
      `SELECT sequence, measured_at, spo2, temperature
         FROM vital_reading
        WHERE monitor_id = $1 AND measured_at >= $2 AND measured_at <= $3
          AND ($4::timestamptz IS NULL OR measured_at < $4::timestamptz)
        ORDER BY measured_at DESC, id DESC
        LIMIT $5`,
      [monitorId, from, to, cursor, limit + 1],
    );
    const page = rows.slice(0, limit);
    const next = rows.length > limit ? new Date(page[page.length - 1]!.measured_at).toISOString() : null;
    return {
      rows: page
        .map((r) => ({
          sequence: r.sequence,
          measuredAt: new Date(r.measured_at).toISOString(),
          spo2: r.spo2,
          temperature: r.temperature,
        }))
        .reverse(), // oldest first: that is the order a chart draws
      nextCursor: next,
    };
  }

  /** Period statistics, computed in SQL rather than over rows shipped to the browser. */
  async stats(
    monitorId: string,
    from: Date,
    to: Date,
  ): Promise<Record<string, { min: number | null; max: number | null; avg: number | null; outOfRangeSeconds: number }>> {
    const { rows } = await this.pool.query(
      `WITH window_rows AS (
         SELECT measured_at, spo2, temperature FROM vital_reading
          WHERE monitor_id = $1 AND measured_at BETWEEN $2 AND $3
       ), thresholds AS (
         SELECT (t->>'parameter') AS parameter, (t->>'operator') AS operator,
                (t->>'value')::numeric AS value
           FROM monitor m, jsonb_array_elements(m.thresholds) t WHERE m.id = $1
       )
       SELECT
         min(spo2) AS spo2_min, max(spo2) AS spo2_max, avg(spo2) AS spo2_avg,
         min(temperature) AS t_min, max(temperature) AS t_max, avg(temperature) AS t_avg,
         -- 200 ms per sample: the simulator's publish interval
         (count(*) FILTER (WHERE spo2 IS NOT NULL AND spo2 <
            (SELECT value FROM thresholds WHERE parameter='spo2' AND operator='lt' LIMIT 1)) * 0.2) AS spo2_out,
         (count(*) FILTER (WHERE temperature IS NOT NULL AND (
            temperature < (SELECT value FROM thresholds WHERE parameter='temperature' AND operator='lt' LIMIT 1)
         OR temperature > (SELECT value FROM thresholds WHERE parameter='temperature' AND operator='gt' LIMIT 1))) * 0.2) AS t_out
       FROM window_rows`,
      [monitorId, from, to],
    );
    const r = rows[0] ?? {};
    const round = (v: number | null): number | null => (v === null || v === undefined ? null : Math.round(v * 10) / 10);
    return {
      spo2: { min: round(r.spo2_min), max: round(r.spo2_max), avg: round(r.spo2_avg), outOfRangeSeconds: Math.round(r.spo2_out ?? 0) },
      temperature: { min: round(r.t_min), max: round(r.t_max), avg: round(r.t_avg), outOfRangeSeconds: Math.round(r.t_out ?? 0) },
    };
  }

  /** Merged event log: alarms, commands and detected gaps, newest first. */
  async events(monitorId: string, limit: number): Promise<unknown[]> {
    const { rows } = await this.pool.query(
      `(SELECT raised_at AS at, 'alarm.raised' AS kind,
               jsonb_build_object('alertId', alert_id, 'severity', severity, 'type', type,
                 'parameter', parameter, 'threshold', threshold, 'value', raised_value,
                 'message', message, 'source', source) AS data
          FROM alarm WHERE monitor_id = $1)
       UNION ALL
       (SELECT cleared_at, 'alarm.cleared',
               jsonb_build_object('alertId', alert_id, 'parameter', parameter,
                 'durationSeconds', EXTRACT(EPOCH FROM (cleared_at - raised_at))::int)
          FROM alarm WHERE monitor_id = $1 AND cleared_at IS NOT NULL)
       UNION ALL
       (SELECT acknowledged_at, 'alarm.acknowledged',
               jsonb_build_object('alertId', alert_id, 'by', acknowledged_by,
                 'reason', ack_reason, 'comment', ack_comment, 'parameter', parameter)
          FROM alarm WHERE monitor_id = $1 AND acknowledged_at IS NOT NULL)
       UNION ALL
       (SELECT detected_at, 'gap.detected',
               jsonb_build_object('from', from_sequence, 'to', to_sequence, 'missing', missing_count)
          FROM sequence_gap WHERE monitor_id = $1)
       UNION ALL
       (SELECT created_at, 'command.' || lower(status),
               jsonb_build_object('id', id, 'type', type, 'payload', payload, 'status', status,
                 'confirmedAt', confirmed_at, 'error', error)
          FROM device_command WHERE monitor_id = $1)
       ORDER BY at DESC NULLS LAST
       LIMIT $2`,
      [monitorId, limit],
    );
    return rows.map((r) => ({ at: new Date(r.at).toISOString(), kind: r.kind, data: r.data }));
  }
}
