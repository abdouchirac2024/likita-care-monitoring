import { ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import type { Pool } from 'pg';
import { HealthController } from './health.controller.js';
import type { MqttConsumerProvider } from '../ingestion/mqtt.provider.js';

const pool = (ok: boolean): Pool =>
  ({
    query: ok ? async () => ({ rows: [] }) : async () => { throw new Error('down'); },
  }) as unknown as Pool;

const mqtt = (ready: boolean): MqttConsumerProvider =>
  ({ isReady: () => ready }) as unknown as MqttConsumerProvider;

describe('HealthController', () => {
  it('is live as long as the process answers', () => {
    expect(new HealthController(pool(true), mqtt(false)).live()).toEqual({ status: 'ok' });
  });

  it('is ready only when the database answers and the MQTT subscription is granted', async () => {
    await expect(new HealthController(pool(true), mqtt(true)).ready()).resolves.toEqual({
      status: 'ready',
      database: true,
      mqtt: true,
    });
  });

  it('is not ready while MQTT is not subscribed, even if the database answers', async () => {
    // Without this, the container would be declared healthy while silently ingesting nothing.
    await expect(new HealthController(pool(true), mqtt(false)).ready()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it('is not ready while the database is down', async () => {
    await expect(new HealthController(pool(false), mqtt(true)).ready()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
