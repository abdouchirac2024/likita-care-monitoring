import { z } from 'zod';

/** The app refuses to start on an invalid configuration rather than failing later. */
const schema = z.object({
  API_PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().min(1),
  MQTT_URL: z.string().min(1),
  SIMULATOR_HTTP_URL: z.string().min(1),
  /** Stable across restarts: it names the persistent MQTT session that queues our messages. */
  MQTT_CLIENT_ID: z.string().min(1).default('likita-monitoring-api'),
  CORS_ORIGIN: z.string().min(1).default('http://localhost:4200'),
  /** A command older than this must never reach a patient's monitor. */
  COMMAND_TTL_SECONDS: z.coerce.number().int().positive().default(60),
});

export type Env = z.infer<typeof schema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n  ');
    throw new Error(`Invalid configuration:\n  ${details}`);
  }
  return parsed.data;
}

export const ENV = Symbol('ENV');
