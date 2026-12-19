import { Inject, Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import mqtt, { type MqttClient } from 'mqtt';
import { ENV, type Env } from '../config/env.js';

/**
 * Separate client from the consumer: publishing needs no persistent session, and sharing one
 * would make a slow publish block message handling.
 */
@Injectable()
export class MqttPublisher implements OnApplicationBootstrap, OnModuleDestroy {
  private client?: MqttClient;

  constructor(@Inject(ENV) private readonly env: Env) {}

  onApplicationBootstrap(): void {
    this.client = mqtt.connect(this.env.MQTT_URL, {
      clientId: `${this.env.MQTT_CLIENT_ID}-pub`,
      protocolVersion: 4,
      clean: true,
      reconnectPeriod: 1000,
    });
    this.client.on('error', () => undefined); // reconnection is automatic; a publish reports its own failure
  }

  async onModuleDestroy(): Promise<void> {
    await this.client?.endAsync(true);
  }

  get connected(): boolean {
    return this.client?.connected ?? false;
  }

  /**
   * QoS 1 and never `retain`: a retained command would be replayed to the device at every
   * reconnection, acting on a patient's monitor long after it was meant to.
   */
  async publish(topic: string, payload: unknown): Promise<void> {
    if (!this.client?.connected) throw new Error('MQTT publisher is not connected');
    await this.client.publishAsync(topic, JSON.stringify(payload), { qos: 1, retain: false });
  }
}
