import { describe, expect, it } from 'vitest';
import { ALERTS_TOPIC, VITALS_TOPIC, alertSchema, parseJson, toDate, vitalsSchema } from './messages.js';

describe('topic patterns', () => {
  it('extracts the monitor id', () => {
    expect(VITALS_TOPIC.exec('monitors/MON-001/vitals')?.[1]).toBe('MON-001');
    expect(ALERTS_TOPIC.exec('monitors/MON-005/alerts')?.[1]).toBe('MON-005');
  });

  it('refuses a monitor id that could break out of its topic segment', () => {
    // A '/', '+' or '#' here would let a crafted id subscribe or publish elsewhere.
    expect(VITALS_TOPIC.test('monitors/MON-001/../all/vitals')).toBe(false);
    expect(VITALS_TOPIC.test('monitors/+/vitals')).toBe(false);
    expect(VITALS_TOPIC.test('monitors/a/b/vitals')).toBe(false);
  });
});

describe('vitalsSchema', () => {
  const valid = {
    deviceId: 'MON-002', patientId: 'PAT-0002', sequence: 128,
    timestamp: '2026-12-08T13:38:42.644Z', scenario: 'desaturation',
    spo2: { value: 95, unit: '%' }, temperature: { value: 36.6, unit: '°C' },
  };

  it('accepts a message from the simulator', () => {
    expect(vitalsSchema.safeParse(valid).success).toBe(true);
  });

  it('accepts a disconnected probe as null, which is not the same as zero', () => {
    const parsed = vitalsSchema.safeParse({ ...valid, spo2: null });
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data.spo2).toBeNull();
  });

  it('refuses an impossible SpO2 and a negative sequence', () => {
    expect(vitalsSchema.safeParse({ ...valid, spo2: { value: 140, unit: '%' } }).success).toBe(false);
    expect(vitalsSchema.safeParse({ ...valid, sequence: -1 }).success).toBe(false);
  });
});

describe('alertSchema', () => {
  const raised = {
    alertId: '4f8f5ce0-a03a-42c3-b322-23e9a6bb63d3', deviceId: 'MON-002', patientId: 'PAT-0002',
    timestamp: '2026-12-08T13:38:46.647Z', type: 'threshold', state: 'raised',
    severity: 'critical', parameter: 'spo2', operator: 'lt', threshold: 90, value: 89,
    message: 'SpO2 89 % < 90 %',
  };

  it('accepts a threshold alarm and a technical one without operator', () => {
    expect(alertSchema.safeParse(raised).success).toBe(true);
    const technical = { ...raised, type: 'technical', severity: 'warning', value: null };
    delete (technical as Record<string, unknown>).operator;
    delete (technical as Record<string, unknown>).threshold;
    expect(alertSchema.safeParse(technical).success).toBe(true);
  });

  it('refuses an unknown severity or state', () => {
    expect(alertSchema.safeParse({ ...raised, severity: 'fatal' }).success).toBe(false);
    expect(alertSchema.safeParse({ ...raised, state: 'maybe' }).success).toBe(false);
  });
});

describe('parsing helpers', () => {
  it('returns undefined rather than throwing on a payload that is not JSON', () => {
    expect(parseJson(Buffer.from('<html>nope'))).toBeUndefined();
  });

  it('rejects a timestamp that is not a real date', () => {
    expect(toDate('not-a-date')).toBeNull();
    expect(toDate('2026-12-08T13:38:42.644Z')).toBeInstanceOf(Date);
  });
});
