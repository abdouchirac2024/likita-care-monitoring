import {
  ConflictException, Inject, Injectable, Logger, NotFoundException,
  type OnApplicationBootstrap, type OnModuleDestroy,
} from '@nestjs/common';
import type { Pool } from 'pg';
import { ENV, type Env } from '../config/env.js';
import { PG_POOL } from '../database/database.module.js';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';
import type { CommandPayload, CreateCommandBody } from './commands.dto.js';
import { validateCommandShape } from './commands.dto.js';
import { canonical } from './canonical.js';
import { MqttPublisher } from './mqtt-publisher.js';

/**
 * Transactional outbox. The command exists in the database before it exists on MQTT, so a
 * broker outage delays it instead of losing it, and an old one expires instead of acting on
 * a patient's monitor hours later.
 *
 * The simulator never acknowledges a command, so SENT only means "the broker has it".
 * CONFIRMED comes from seeing the requested state in GET /monitors, mirrored on `monitor`.
 */
@Injectable()
export class CommandsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(CommandsService.name);
  private timer?: NodeJS.Timeout;
  private ticking = false;

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(ENV) private readonly env: Env,
    private readonly publisher: MqttPublisher,
    private readonly realtime: RealtimeGateway,
  ) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => void this.tick(), 1000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async create(body: CreateCommandBody): Promise<unknown> {
    const shapeError = validateCommandShape(body.payload);
    if (shapeError) throw new ConflictException(shapeError);

    const monitor = await this.pool.query('SELECT 1 FROM monitor WHERE id = $1', [body.monitorId]);
    if (!monitor.rowCount) throw new NotFoundException('Ce moniteur est introuvable.');

    const expiresAt = new Date(Date.now() + this.env.COMMAND_TTL_SECONDS * 1000);
    const inserted = await this.pool.query(
      `INSERT INTO device_command (id, monitor_id, type, payload, expires_at, requested_by)
       VALUES ($1, $2, $3, $4::jsonb, $5, $6)
       ON CONFLICT (id) DO NOTHING
       RETURNING *`,
      [body.id, body.monitorId, body.payload.command, JSON.stringify(body.payload), expiresAt, body.requestedBy ?? null],
    );

    if (inserted.rows[0]) {
      void this.tick(); // publish now rather than waiting for the next second
      return toCommand(inserted.rows[0]);
    }

    // Same id already used: a retry returns it, a different body is a client bug.
    const existing = await this.pool.query('SELECT * FROM device_command WHERE id = $1', [body.id]);
    const row = existing.rows[0]!;
    if (canonical(row.payload) !== canonical(body.payload) || row.monitor_id !== body.monitorId) {
      throw new ConflictException('Cet identifiant de commande est déjà utilisé.');
    }
    return toCommand(row);
  }

  async list(monitorId: string | undefined, limit: number): Promise<unknown[]> {
    const { rows } = await this.pool.query(
      `SELECT * FROM device_command
        WHERE ($1::text IS NULL OR monitor_id = $1)
        ORDER BY created_at DESC LIMIT $2`,
      [monitorId ?? null, limit],
    );
    return rows.map(toCommand);
  }

  /** One pass: expire, publish what is due, confirm what the simulator has applied. */
  async tick(): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      await this.expireOverdue();
      await this.publishDue();
      await this.confirmApplied();
    } catch (error) {
      this.logger.warn(`dispatcher tick failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.ticking = false;
    }
  }

  private async expireOverdue(): Promise<void> {
    const { rowCount } = await this.pool.query(
      `UPDATE device_command SET status = 'EXPIRED'
        WHERE status IN ('PENDING', 'SENT') AND expires_at < now()`,
    );
    if (rowCount) this.realtime.emit('command.changed', { expired: rowCount });
  }

  private async publishDue(): Promise<void> {
    if (!this.publisher.connected) return; // the command waits in the outbox, it is not lost

    const client = await this.pool.connect();
    let rows: Array<Record<string, unknown>> = [];
    try {
      // SKIP LOCKED so a second instance would take other rows rather than wait.
      await client.query('BEGIN');
      const due = await client.query(
        `SELECT * FROM device_command
          WHERE status = 'PENDING' AND expires_at > now()
          ORDER BY created_at
          FOR UPDATE SKIP LOCKED LIMIT 20`,
      );
      rows = due.rows;
      await client.query('COMMIT');
    } finally {
      client.release();
    }

    for (const row of rows) {
      // The topic is built from the monitor id read back from the database, never from input.
      const topic = `monitors/${String(row.monitor_id)}/commands`;
      try {
        await this.publisher.publish(topic, row.payload);
        const { rows: updated } = await this.pool.query(
          `UPDATE device_command SET status = 'SENT', sent_at = now(), attempts = attempts + 1
            WHERE id = $1 AND status = 'PENDING' RETURNING *`,
          [row.id],
        );
        if (updated[0]) this.realtime.emit('command.changed', toCommand(updated[0]));
      } catch (error) {
        await this.pool.query(
          `UPDATE device_command SET attempts = attempts + 1, error = $2 WHERE id = $1`,
          [row.id, error instanceof Error ? error.message : 'publish failed'],
        );
      }
    }
  }

  /**
   * A command is confirmed when the mirrored simulator state matches what it asked for.
   * Every transition is enforced in the WHERE clause, so a final state is never left.
   */
  private async confirmApplied(): Promise<void> {
    const { rows } = await this.pool.query(
      `SELECT c.*, m.running, m.scenario, m.spo2_enabled, m.temperature_enabled, m.thresholds, m.synced_at
         FROM device_command c JOIN monitor m ON m.id = c.monitor_id
        WHERE c.status = 'SENT' AND c.sent_at IS NOT NULL`,
    );
    for (const row of rows) {
      // Only state observed after the command left can confirm it.
      if (!row.synced_at || new Date(row.synced_at) < new Date(row.sent_at)) continue;
      if (!isApplied(row.payload as CommandPayload, row)) continue;
      const { rows: updated } = await this.pool.query(
        `UPDATE device_command SET status = 'CONFIRMED', confirmed_at = now()
          WHERE id = $1 AND status = 'SENT' RETURNING *`,
        [row.id],
      );
      if (updated[0]) this.realtime.emit('command.changed', toCommand(updated[0]));
    }
  }
}


function isApplied(payload: CommandPayload, state: Record<string, unknown>): boolean {
  const thresholds = (state.thresholds ?? []) as Array<{ parameter: string; operator: string; value: number }>;
  switch (payload.command) {
    case 'start':
      return state.running === true;
    case 'stop':
      return state.running === false;
    case 'set-scenario':
      return state.scenario === payload.scenario;
    case 'set-parameters':
      return (
        (payload.spo2 === undefined || state.spo2_enabled === payload.spo2) &&
        (payload.temperature === undefined || state.temperature_enabled === payload.temperature)
      );
    case 'set-threshold':
      return thresholds.some(
        (t) => t.parameter === payload.parameter && t.operator === payload.operator && t.value === payload.value,
      );
    case 'remove-threshold':
      return !thresholds.some((t) => t.parameter === payload.parameter && t.operator === payload.operator);
    default:
      return false;
  }
}

function toCommand(r: Record<string, unknown>): unknown {
  const iso = (v: unknown): string | null => (v ? new Date(v as string).toISOString() : null);
  return {
    id: r.id,
    monitorId: r.monitor_id,
    type: r.type,
    payload: r.payload,
    status: r.status,
    attempts: r.attempts,
    error: r.error,
    requestedBy: r.requested_by,
    createdAt: iso(r.created_at),
    expiresAt: iso(r.expires_at),
    sentAt: iso(r.sent_at),
    confirmedAt: iso(r.confirmed_at),
  };
}
