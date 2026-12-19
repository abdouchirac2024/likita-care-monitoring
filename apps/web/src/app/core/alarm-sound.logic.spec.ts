import { describe, expect, it } from 'vitest';
import { decideSound, muteIsStale, muteSecondsLeft, type MuteState } from './alarm-sound.logic.js';
import type { Alarm } from './types.js';

const NOW = 1_000_000;

const alarm = (over: Partial<Alarm>): Alarm =>
  ({
    alertId: 'a1', monitorId: 'MON-001', patientId: 'PAT-0001', bedLabel: 'Lit 1',
    type: 'threshold', severity: 'critical', parameter: 'spo2', operator: 'lt', threshold: 90,
    message: '', raisedAt: '', raisedValue: 86, clearedAt: null, clearedValue: null,
    acknowledgedAt: null, acknowledgedBy: null, ackReason: null, ackComment: null,
    source: 'mqtt', durationSeconds: null, active: true, ...over,
  }) as Alarm;

const mute = (ids: string[], untilOffset = 120_000): MuteState => ({
  until: NOW + untilOffset,
  alertIds: new Set(ids),
});

describe('decideSound', () => {
  it('stays silent when nothing is active', () => {
    expect(decideSound([], null, NOW)).toBeNull();
    expect(decideSound([alarm({ active: false })], null, NOW)).toBeNull();
  });

  it('rings for an active critical alarm', () => {
    expect(decideSound([alarm({})], null, NOW)).toBe('critical');
  });

  it('plays only one sound, critical before technical', () => {
    const sounds = decideSound(
      [alarm({ alertId: 'a1', type: 'technical', severity: 'warning' }), alarm({ alertId: 'a2' })],
      null,
      NOW,
    );
    expect(sounds).toBe('critical');
  });

  it('plays the technical sound when no critical alarm is ringing', () => {
    expect(decideSound([alarm({ type: 'technical', severity: 'warning' })], null, NOW)).toBe('technical');
  });

  it('stops when the alarm is acknowledged, even though it stays active', () => {
    // Acknowledging silences the sound; it does not resolve the alarm.
    expect(decideSound([alarm({ acknowledgedAt: '2026-12-19T10:00:00Z' })], null, NOW)).toBeNull();
  });

  it('stops when the alarm is cleared', () => {
    expect(decideSound([alarm({ active: false, clearedAt: '2026-12-19T10:00:00Z' })], null, NOW)).toBeNull();
  });

  it('is silent while the 2-minute mute covers every ringing alarm', () => {
    expect(decideSound([alarm({ alertId: 'a1' })], mute(['a1']), NOW)).toBeNull();
  });

  it('rings again as soon as a NEW alarm appears during the mute', () => {
    // The whole point of the rule: silencing must never hide a new event.
    expect(decideSound([alarm({ alertId: 'a1' }), alarm({ alertId: 'a2' })], mute(['a1']), NOW)).toBe('critical');
  });

  it('rings again once the mute has expired, if the alarm is still active', () => {
    expect(decideSound([alarm({ alertId: 'a1' })], mute(['a1'], -1), NOW)).toBe('critical');
  });
});

describe('mute status', () => {
  it('counts the seconds left, for the always-visible indicator', () => {
    expect(muteSecondsLeft(mute(['a1'], 120_000), NOW)).toBe(120);
    expect(muteSecondsLeft(mute(['a1'], -1), NOW)).toBe(0);
    expect(muteSecondsLeft(null, NOW)).toBe(0);
  });

  it('knows when the mute no longer silences anything', () => {
    expect(muteIsStale([alarm({ alertId: 'a1' })], mute(['a1']), NOW)).toBe(false);
    expect(muteIsStale([alarm({ alertId: 'a2' })], mute(['a1']), NOW)).toBe(true);
    expect(muteIsStale([alarm({ alertId: 'a1' })], mute(['a1'], -1), NOW)).toBe(true);
  });
});
