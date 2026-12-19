import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import type { Pool } from 'pg';
import { z } from 'zod';
import { ENV, type Env } from '../config/env.js';
import { PG_POOL } from '../database/database.module.js';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';

const stateSchema = z.array(
  z.object({
    deviceId: z.string().min(1).max(64),
    patientId: z.string().min(1).max(64),
    running: z.boolean(),
    scenario: z.string().max(64),
    enabled: z.object({ spo2: z.boolean(), temperature: z.boolean() }),
    thresholds: z.array(
      z.object({
        parameter: z.enum(['spo2', 'temperature']),
        operator: z.enum(['lt', 'gt']),
        value: z.number(),
      }),
    ),
    activeAlarms: z.array(z.string().max(64)),
    sequence: z.number().int().nonnegative(),
  }),
);

/**
 * The simulator keeps no retained message, so an alarm raised before we subscribed is lost
 * for good — and its scenarios stay at their worst level, so it is never raised again.
 * Polling GET /monitors is the only way to know the truth. It also tells us when a command
 * has actually been applied, which is what turns a command from "Envoyée" into "Confirmée".
 *
 * MQTT stays the source of truth for alarms it delivered; polling only fills the holes and
 * closes what it opened itself.
 */
@Injectable()
export class SimulatorStateService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(SimulatorStateService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(ENV) private readonly env: Env,
    private readonly realtime: RealtimeGateway,
  ) {}

  onApplicationBootstrap(): void {
    void this.refresh();
    this.timer = setInterval(() => void this.refresh(), 2000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Never throws: the simulator being unreachable must not take the API down. */
  async refresh(): Promise<void> {
    if (this.running) return; // a slow poll must not pile up on the next tick
    this.running = true;
    try {
      const response = await fetch(`${this.env.SIMULATOR_HTTP_URL}/monitors`, {
        signal: AbortSignal.timeout(3000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const parsed = stateSchema.safeParse(await response.json());
      if (!parsed.success) throw new Error('unexpected /monitors payload');
      await this.apply(parsed.data);
    } catch (error) {
      this.logger.debug(`simulator state unavailable: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.running = false;
    }
  }

  private async apply(states: z.infer<typeof stateSchema>): Promise<void> {
    let changed = false;
    for (const state of states) {
      const updated = await this.pool.query(
        `UPDATE monitor
            SET running = $2, scenario = $3, spo2_enabled = $4, temperature_enabled = $5,
                thresholds = $6::jsonb, synced_at = now()
          WHERE id = $1
            AND (running, scenario, spo2_enabled, temperature_enabled, thresholds)
              IS DISTINCT FROM ($2, $3, $4, $5, $6::jsonb)`,
        [
          state.deviceId,
          state.running,
          state.scenario,
          state.enabled.spo2,
          state.enabled.temperature,
          JSON.stringify(state.thresholds),
        ],
      );
      if (updated.rowCount) changed = true;
      changed = (await this.reconcileAlarms(state)) || changed;
    }
    if (changed) this.realtime.emit('monitor.changed', { refreshed: true });
  }

  /** `activeAlarms` entries look like "spo2:lt" or "spo2" for a technical alert. */
  private async reconcileAlarms(state: z.infer<typeof stateSchema>[number]): Promise<boolean> {
    let changed = false;
    const active = state.activeAlarms.map((key) => {
      const [parameter, operator] = key.split(':');
      return { parameter: parameter ?? '', operator: operator ?? null };
    });

    for (const { parameter, operator } of active) {
      if (parameter !== 'spo2' && parameter !== 'temperature') continue;
      const threshold = state.thresholds.find(
        (t) => t.parameter === parameter && t.operator === operator,
      );
      const inserted = await this.pool.query(
        `INSERT INTO alarm (alert_id, monitor_id, patient_id, type, severity, parameter, operator,
                            threshold, message, raised_at, source, raised_value)
         SELECT gen_random_uuid(), $1, m.patient_id, $2, $3, $4, $5, $6, $7, now(), 'reconciled',
                -- Without this the banner would read "SpO2 – – % < 90 %": take the latest value.
                (SELECT CASE WHEN $4 = 'spo2' THEN v.spo2 ELSE v.temperature END
                   FROM vital_reading v WHERE v.monitor_id = $1
                  ORDER BY v.measured_at DESC, v.id DESC LIMIT 1)
           FROM monitor m WHERE m.id = $1
         ON CONFLICT DO NOTHING`,
        [
          state.deviceId,
          operator ? 'threshold' : 'technical',
          operator ? 'critical' : 'warning',
          parameter,
          operator,
          threshold?.value ?? null,
          operator
            ? `${parameter === 'spo2' ? 'SpO2' : 'Température'} ${operator === 'lt' ? '<' : '>'} ${threshold?.value ?? '?'}`
            : 'Capteur débranché',
        ],
      );
      // Self-healing: an alarm reconciled before any reading arrived has no value yet.
      await this.pool.query(
        `UPDATE alarm a SET raised_value = (
             SELECT CASE WHEN a.parameter = 'spo2' THEN v.spo2 ELSE v.temperature END
               FROM vital_reading v WHERE v.monitor_id = a.monitor_id
              ORDER BY v.measured_at DESC, v.id DESC LIMIT 1)
          WHERE a.monitor_id = $1 AND a.parameter = $2
            AND COALESCE(a.operator, 'none') = $3
            AND a.cleared_at IS NULL AND a.source = 'reconciled' AND a.raised_value IS NULL`,
        [state.deviceId, parameter, operator ?? 'none'],
      );

      if (inserted.rowCount) {
        changed = true;
        this.logger.log(`reconciled an alarm raised before we subscribed: ${state.deviceId} ${parameter}`);
      }
    }

    // Close only what polling opened: an MQTT alarm is closed by its own `cleared` message.
    const keys = active.map(({ parameter, operator }) => `${parameter}:${operator ?? 'none'}`);
    const closed = await this.pool.query(
      `UPDATE alarm SET cleared_at = now()
        WHERE monitor_id = $1 AND cleared_at IS NULL AND source = 'reconciled'
          AND (parameter || ':' || COALESCE(operator, 'none')) <> ALL ($2::text[])`,
      [state.deviceId, keys],
    );
    return changed || (closed.rowCount ?? 0) > 0;
  }
}
