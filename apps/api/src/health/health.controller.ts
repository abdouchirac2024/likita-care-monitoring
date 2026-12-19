import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/database.module.js';
import { MqttConsumerProvider } from '../ingestion/mqtt.provider.js';

@Controller('health')
export class HealthController {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly mqtt: MqttConsumerProvider,
  ) {}

  /** The process is alive. Used by the starter's web app to show "Serveur connecté". */
  @Get()
  live(): { status: string } {
    return { status: 'ok' };
  }

  /** Ready means PostgreSQL answers AND the MQTT subscription was granted at QoS 1. */
  @Get('ready')
  async ready(): Promise<{ status: string; database: boolean; mqtt: boolean }> {
    let database = false;
    try {
      await this.pool.query('SELECT 1');
      database = true;
    } catch {
      database = false;
    }
    const mqtt = this.mqtt.isReady();
    if (!database || !mqtt) {
      throw new ServiceUnavailableException({ status: 'not-ready', database, mqtt });
    }
    return { status: 'ready', database, mqtt };
  }
}
