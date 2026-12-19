import mqtt, { type IClientOptions, type IPublishPacket, type MqttClient } from 'mqtt';

export interface IncomingMessage {
  topic: string;
  payload: Buffer;
}

export interface MqttConsumerOptions {
  url: string;
  /** Must be stable across restarts: it names the persistent session the broker queues into. */
  clientId: string;
  topics: string[];
  connection?: IClientOptions;
  /** Resolves only once the message is durably stored. Must be idempotent. */
  handle: (message: IncomingMessage) => Promise<void>;
  onError?: (error: unknown) => void;
  onStatus?: (status: { connected: boolean; subscribed: boolean }) => void;
  maxRetryDelayMs?: number;
}

/**
 * At-least-once MQTT consumer: the PUBACK is sent only after `handle` resolves.
 *
 * MQTT.js sends the PUBACK from inside the `handleMessage` callback, so calling it after the
 * COMMIT is what makes "acknowledge after commit" true. The ordinary `client.on('message')`
 * listener — and the NestJS MQTT transport built on it — is fired before and does not wait,
 * so a crash between delivery and commit would lose the message there.
 * Verified in mqtt@5.18, build/lib/handlers/publish.js.
 *
 * The simulator's broker speaks MQTT 3.1.1: the session is carried by `clean: false` alone
 * (`sessionExpiryInterval` is an MQTT 5 property and does not exist here).
 *
 * Messages are handled one at a time, which keeps order and applies natural backpressure.
 */
export class MqttConsumer {
  private readonly client: MqttClient;
  private readonly options: MqttConsumerOptions;
  private connectionId = 0;
  private stopped = false;
  private subscribed = false;

  constructor(options: MqttConsumerOptions) {
    this.options = options;
    this.client = mqtt.connect(options.url, {
      reconnectPeriod: 1000,
      ...options.connection,
      protocolVersion: 4, // MQTT 3.1.1, what the simulator's broker speaks
      clientId: options.clientId,
      clean: false, // the broker keeps our subscription and queues messages while we are down
      manualConnect: true,
    });
    this.client.handleMessage = (packet, done) => void this.process(packet, done);
    this.client.on('error', (error) => options.onError?.(error));
    this.client.on('close', () => {
      this.connectionId++;
      this.subscribed = false;
      options.onStatus?.({ connected: false, subscribed: false });
    });
    this.client.on('connect', () => this.subscribe());
  }

  start(): void {
    this.client.connect();
  }

  async stop(): Promise<void> {
    // An unfinished message stays unacknowledged, so the broker delivers it again.
    this.stopped = true;
    await this.client.endAsync(true);
  }

  isReady(): boolean {
    return this.client.connected && this.subscribed;
  }

  private subscribe(): void {
    this.client.subscribe(this.options.topics, { qos: 1 }, (error, granted) => {
      if (error) {
        this.options.onError?.(error);
        return;
      }
      for (const grant of granted ?? []) {
        if (grant.qos !== 1) {
          // A silent downgrade to QoS 0 would break the no-loss promise without any error.
          this.options.onError?.(new Error(`Subscription to ${grant.topic} not granted with QoS 1`));
          return;
        }
      }
      this.subscribed = true;
      this.options.onStatus?.({ connected: true, subscribed: true });
    });
  }

  private async process(packet: IPublishPacket, done: (error?: Error) => void): Promise<void> {
    const connectionId = this.connectionId;
    const isCurrent = (): boolean => !this.stopped && connectionId === this.connectionId;
    const message: IncomingMessage = { topic: packet.topic, payload: Buffer.from(packet.payload) };

    for (let attempt = 0; isCurrent(); attempt++) {
      try {
        await this.options.handle(message);
        // After a reconnection the broker redelivers: only the current delivery may be acknowledged.
        if (isCurrent()) done();
        return;
      } catch (error) {
        this.options.onError?.(error);
        const delay = Math.min(100 * 2 ** attempt, this.options.maxRetryDelayMs ?? 5000);
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }
}
