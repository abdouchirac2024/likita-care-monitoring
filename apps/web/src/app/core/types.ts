export type Parameter = 'spo2' | 'temperature';
export type PeriodKey = '1min' | '15min' | '1h';

export interface Threshold {
  parameter: Parameter;
  operator: 'lt' | 'gt';
  value: number;
}

export interface MonitorSummary {
  monitorId: string;
  patientId: string;
  bedLabel: string;
  displayName: string;
  ageYears: number | null;
  gestationalWeeks: number | null;
  parity: string | null;
  midwife: string | null;
  admittedAt: string | null;
  scenario: string | null;
  running: boolean;
  spo2Enabled: boolean;
  temperatureEnabled: boolean;
  thresholds: Threshold[];
  lastSeenAt: string | null;
  lastSequence: number | null;
  spo2: number | null;
  temperature: number | null;
  measuredAt: string | null;
  activeAlarms: number;
  activeCriticalAlarms: number;
  missingMessages: number;
  sparkSpo2: number[];
  sparkTemperature: number[];
}

export interface Reading {
  sequence: number;
  measuredAt: string;
  spo2: number | null;
  temperature: number | null;
}

export interface Alarm {
  alertId: string;
  monitorId: string;
  patientId: string;
  bedLabel: string | null;
  type: 'threshold' | 'technical';
  severity: 'critical' | 'warning';
  parameter: Parameter;
  operator: 'lt' | 'gt' | null;
  threshold: number | null;
  message: string;
  raisedAt: string;
  raisedValue: number | null;
  clearedAt: string | null;
  clearedValue: number | null;
  acknowledgedAt: string | null;
  acknowledgedBy: string | null;
  ackReason: string | null;
  ackComment: string | null;
  source: 'mqtt' | 'reconciled';
  durationSeconds: number | null;
  active: boolean;
}

export interface DeviceCommand {
  id: string;
  monitorId: string;
  type: string;
  payload: Record<string, unknown>;
  status: 'PENDING' | 'SENT' | 'CONFIRMED' | 'FAILED' | 'EXPIRED';
  error: string | null;
  createdAt: string;
  sentAt: string | null;
  confirmedAt: string | null;
}

export interface MonitorEvent {
  at: string;
  kind: string;
  data: Record<string, unknown>;
}

export interface Stats {
  min: number | null;
  max: number | null;
  avg: number | null;
  outOfRangeSeconds: number;
}

export const ACK_REASONS = [
  { value: 'patient-examined', label: 'Patiente examinée, situation prise en charge' },
  { value: 'probe-repositioned', label: 'Capteur repositionné ou remplacé' },
  { value: 'false-alarm', label: 'Fausse alarme (mouvement, capteur mal posé)' },
  { value: 'other', label: 'Autre' },
] as const;

/** Shown to the user whenever a call fails: never the technical cause. */
export const GENERIC_ERROR =
  'Un incident est survenu, réessayez plus tard ou contactez le support.';
