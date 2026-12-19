import {
  Inject,
  Injectable,
  Logger,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { ENV, type Env } from '../config/env.js';
import { IngestionService } from './ingestion.service.js';
import { MqttConsumer } from './mqtt-consumer.js';

/**
 * Owns the consumer's life cycle. Starting late (bootstrap) and stopping early (shutdown)
 * guarantees the database is up while messages are being acknowledged.
 */
@Injectable()
export class MqttConsumerProvider implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger('MqttConsumer');
  private consumer?: MqttConsumer;

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly ingestion: IngestionService,
  ) {}

  onApplicationBootstrap(): void {
    this.consumer = new MqttConsumer({
      url: this.env.MQTT_URL,
      clientId: this.env.MQTT_CLIENT_ID,
      topics: ['monitors/+/vitals', 'monitors/+/alerts'],
      handle: (message) => this.ingestion.handle(message),
      onError: (error) =>
        this.logger.warn(error instanceof Error ? error.message : String(error)),
      onStatus: ({ connected, subscribed }) =>
        this.logger.log(`connected=${connected} subscribed=${subscribed}`),
    });
    this.consumer.start();
  }

  async beforeApplicationShutdown(): Promise<void> {
    await this.consumer?.stop();
  }

  /** Ready only when the subscription was granted at QoS 1. */
  isReady(): boolean {
    return this.consumer?.isReady() ?? false;
  }
}
