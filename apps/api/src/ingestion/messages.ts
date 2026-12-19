import { z } from 'zod';

/**
 * MQTT input is validated as strictly as HTTP input. Shapes mirror
 * packages/contracts/index.d.ts; anything else is rejected, never guessed.
 */

export const VITALS_TOPIC = /^monitors\/([A-Za-z0-9_-]{1,64})\/vitals$/;
export const ALERTS_TOPIC = /^monitors\/([A-Za-z0-9_-]{1,64})\/alerts$/;

/** Bounds mirror the database CHECK constraints, so a bad value is caught before SQL. */
const measurement = (min: number, max: number) =>
  z.object({ value: z.number().min(min).max(max), unit: z.string().max(8) });

export const vitalsSchema = z.object({
  deviceId: z.string().min(1).max(64),
  patientId: z.string().min(1).max(64),
  sequence: z.number().int().nonnegative(),
  timestamp: z.string().min(1),
  scenario: z.string().max(64).optional(),
  spo2: measurement(0, 100).nullable().optional(),
  temperature: measurement(0, 60).nullable().optional(),
});
export type VitalsPayload = z.infer<typeof vitalsSchema>;

export const alertSchema = z.object({
  alertId: z.string().uuid(),
  deviceId: z.string().min(1).max(64),
  patientId: z.string().min(1).max(64),
  timestamp: z.string().min(1),
  type: z.enum(['threshold', 'technical']),
  state: z.enum(['raised', 'cleared']),
  severity: z.enum(['critical', 'warning']),
  parameter: z.enum(['spo2', 'temperature']),
  operator: z.enum(['lt', 'gt']).optional(),
  threshold: z.number().optional(),
  value: z.number().nullable(),
  message: z.string().max(500),
});
export type AlertPayload = z.infer<typeof alertSchema>;

export function parseJson(payload: Buffer): unknown {
  try {
    return JSON.parse(payload.toString('utf8')) as unknown;
  } catch {
    return undefined;
  }
}

/** The device clock must be a real date; a bad one would poison every history query. */
export function toDate(iso: string): Date | null {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}
