import type { Alarm } from './types.js';

export type SoundKind = 'critical' | 'technical';

/** What the user silenced, and which alarms were known at that moment. */
export interface MuteState {
  until: number; // epoch ms
  alertIds: ReadonlySet<string>;
}

/**
 * Pure: decides which single sound must be playing right now.
 *
 * Rules from the brief:
 *  - a critical alarm sounds while it is active and not acknowledged;
 *  - a technical alarm has its own sound;
 *  - only one sound at a time, critical before technical;
 *  - "Couper le son 2 min" silences the alarms known at that moment, not later ones:
 *    a NEW alarm restarts the sound immediately;
 *  - when the mute expires, the sound comes back if an alarm is still active.
 */
export function decideSound(alarms: readonly Alarm[], mute: MuteState | null, now: number): SoundKind | null {
  const ringing = alarms.filter((a) => a.active && a.acknowledgedAt === null);
  if (ringing.length === 0) return null;

  const muteApplies =
    mute !== null && now < mute.until && ringing.every((a) => mute.alertIds.has(a.alertId));
  if (muteApplies) return null;

  return ringing.some((a) => a.severity === 'critical') ? 'critical' : 'technical';
}

/** Seconds left on the mute, for the always-visible sound status. 0 when nothing is muted. */
export function muteSecondsLeft(mute: MuteState | null, now: number): number {
  if (!mute || now >= mute.until) return 0;
  return Math.ceil((mute.until - now) / 1000);
}

/** True when the mute no longer silences anything, so the UI stops claiming it does. */
export function muteIsStale(alarms: readonly Alarm[], mute: MuteState | null, now: number): boolean {
  if (!mute) return false;
  if (now >= mute.until) return true;
  const ringing = alarms.filter((a) => a.active && a.acknowledgedAt === null);
  return ringing.length > 0 && !ringing.every((a) => mute.alertIds.has(a.alertId));
}
