/** French formatting, used everywhere so the UI never shows a raw value or a locale default. */

export function vital(value: number | null | undefined, decimals = 0): string {
  // Never "0" for a missing value: a disconnected probe must not look like a reading.
  if (value === null || value === undefined) return '– –';
  return value.toFixed(decimals).replace('.', ',');
}

export function elapsed(seconds: number | null): string {
  if (seconds === null) return '– –';
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`;
}

export function duration(seconds: number | null): string {
  if (seconds === null) return '–';
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function clock(iso: string | null | undefined): string {
  if (!iso) return '– –';
  return new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function shortClock(iso: string | null | undefined): string {
  if (!iso) return '– –';
  return new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

export const PARAMETER_LABEL: Record<string, string> = { spo2: 'SpO2', temperature: 'Température' };
export const UNIT: Record<string, string> = { spo2: '%', temperature: '°C' };

export function thresholdLabel(parameter: string, operator: string | null, value: number | null): string {
  if (operator === null || value === null) return 'débranché';
  return `${operator === 'lt' ? '<' : '>'} ${vital(value, parameter === 'temperature' ? 1 : 0)} ${UNIT[parameter] ?? ''}`.trim();
}
