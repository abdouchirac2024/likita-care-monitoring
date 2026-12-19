import { Injectable, Logger } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';
import { IngestionRepository } from './ingestion.repository.js';
import type { IncomingMessage } from './mqtt-consumer.js';
import {
  ALERTS_TOPIC,
  VITALS_TOPIC,
  alertSchema,
  parseJson,
  toDate,
  vitalsSchema,
} from './messages.js';
import { detectGap } from './sequence-gap.js';

/** What the caller must emit once the transaction is committed. */
type AfterCommit = Array<() => void>;

@Injectable()
export class IngestionService {
  private readonly logger = new Logger(IngestionService.name);

  constructor(
    private readonly repository: IngestionRepository,
    private readonly realtime: RealtimeGateway,
  ) {}

  /**
   * Stores one MQTT message. Resolving means it is committed: the caller may acknowledge.
   * Throwing means it is not, and the broker will deliver it again.
   */
  async handle(message: IncomingMessage): Promise<void> {
    const vitals = VITALS_TOPIC.exec(message.topic);
    if (vitals) return this.handleVitals(message, vitals[1]!);

    const alerts = ALERTS_TOPIC.exec(message.topic);
    if (alerts) return this.handleAlert(message, alerts[1]!);

    // Unknown topic: kept, never dropped, never blocking the queue.
    await this.repository.reject(message.topic, message.payload, 'UNKNOWN_TOPIC');
  }

  private async handleVitals(message: IncomingMessage, monitorId: string): Promise<void> {
    const parsed = vitalsSchema.safeParse(parseJson(message.payload));
    if (!parsed.success) {
      await this.repository.reject(message.topic, message.payload, 'INVALID_PAYLOAD');
      return;
    }
    const payload = parsed.data;
    if (payload.deviceId !== monitorId) {
      await this.repository.reject(message.topic, message.payload, 'TOPIC_PAYLOAD_MISMATCH');
      return;
    }
    const measuredAt = toDate(payload.timestamp);
    if (!measuredAt) {
      await this.repository.reject(message.topic, message.payload, 'INVALID_TIMESTAMP');
      return;
    }

    const after = await this.repository.inTransaction(async (tx: PoolClient) => {
      const monitor = await this.repository.lockMonitor(tx, monitorId);
      if (!monitor) {
        await this.rejectInTx(tx, message, 'UNKNOWN_MONITOR');
        return [];
      }
      const reading = await this.repository.insertReading(
        tx,
        monitorId,
        monitor.patientId,
        payload,
        measuredAt,
      );
      // Already stored: a redelivery must change nothing at all, not even the gap history.
      if (!reading) return [];

      const emits: AfterCommit = [];
      const gap = detectGap(monitor.lastSequence, payload.sequence);
      if (gap) {
        await this.repository.recordGap(tx, { monitorId, ...gap });
        emits.push(() => this.realtime.emit('gap.detected', { monitorId, ...gap }));
      }
      await this.repository.touchMonitor(
        tx,
        monitorId,
        payload.sequence,
        payload.scenario ?? null,
        new Date(),
      );
      emits.push(() => this.realtime.emit('reading.created', reading));
      return emits;
    });

    // Emitted after the commit, never from inside the transaction.
    for (const emit of after) emit();
  }

  private async handleAlert(message: IncomingMessage, monitorId: string): Promise<void> {
    const parsed = alertSchema.safeParse(parseJson(message.payload));
    if (!parsed.success) {
      await this.repository.reject(message.topic, message.payload, 'INVALID_PAYLOAD');
      return;
    }
    const payload = parsed.data;
    if (payload.deviceId !== monitorId) {
      await this.repository.reject(message.topic, message.payload, 'TOPIC_PAYLOAD_MISMATCH');
      return;
    }
    const at = toDate(payload.timestamp);
    if (!at) {
      await this.repository.reject(message.topic, message.payload, 'INVALID_TIMESTAMP');
      return;
    }

    const changed = await this.repository.inTransaction(async (tx: PoolClient) => {
      const monitor = await this.repository.lockMonitor(tx, monitorId);
      if (!monitor) {
        await this.rejectInTx(tx, message, 'UNKNOWN_MONITOR');
        return false;
      }
      return this.repository.upsertAlarm(tx, monitorId, monitor.patientId, payload, at);
    });

    if (changed) {
      this.realtime.emit('alarm.changed', {
        alertId: payload.alertId,
        monitorId,
        state: payload.state,
        severity: payload.severity,
        type: payload.type,
      });
    }
  }

  private async rejectInTx(tx: PoolClient, message: IncomingMessage, reason: string): Promise<void> {
    this.logger.warn(`${reason} on ${message.topic}`); // never the full payload: it is patient data
    await tx.query('INSERT INTO rejected_message (topic, payload, reason) VALUES ($1, $2, $3)', [
      message.topic,
      message.payload,
      reason,
    ]);
  }
}
