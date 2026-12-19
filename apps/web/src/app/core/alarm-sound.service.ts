import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { MonitoringStore } from './monitoring.store.js';
import { decideSound, muteIsStale, muteSecondsLeft, type MuteState, type SoundKind } from './alarm-sound.logic.js';

const MUTE_MS = 2 * 60 * 1000;
const FILES: Record<SoundKind, string> = {
  critical: '/sounds/alarm-critical.wav',
  technical: '/sounds/alarm-technical.wav',
};

/**
 * One loop, driven by a pure decision, not one sound per event.
 * Browsers refuse to play audio before a user gesture, so the state is always visible and
 * an "Activer le son" button is offered until playback actually works.
 */
@Injectable({ providedIn: 'root' })
export class AlarmSoundService {
  private readonly store = inject(MonitoringStore);
  private readonly players = new Map<SoundKind, HTMLAudioElement>();
  private readonly muteSignal = signal<MuteState | null>(null);
  private readonly blockedSignal = signal(true);
  private playing: SoundKind | null = null;

  /** True while the browser has not allowed playback: shown as "Son désactivé". */
  readonly blocked = this.blockedSignal.asReadonly();
  readonly mutedSecondsLeft = computed(() => muteSecondsLeft(this.muteSignal(), this.store.now()));
  readonly muted = computed(() => this.mutedSecondsLeft() > 0);

  /** The sound that should be heard right now, independently of whether it can be. */
  readonly required = computed(() =>
    decideSound(this.store.alarms(), this.muteSignal(), this.store.now()),
  );

  constructor() {
    effect(() => {
      // Drop a mute that no longer silences anything, so the countdown never lies.
      if (muteIsStale(this.store.alarms(), this.muteSignal(), this.store.now())) {
        this.muteSignal.set(null);
      }
      this.sync(this.required());
    });
  }

  /** Called from a click: the only moment a browser lets us start audio. */
  async enable(): Promise<void> {
    for (const kind of ['critical', 'technical'] as const) {
      const player = this.player(kind);
      try {
        await player.play();
        player.pause();
        player.currentTime = 0;
      } catch {
        this.blockedSignal.set(true);
        return;
      }
    }
    this.blockedSignal.set(false);
    this.sync(this.required());
  }

  /** Silences the alarms known right now. A new one restarts the sound immediately. */
  muteForTwoMinutes(): void {
    const ringing = this.store.alarms().filter((a) => a.active && a.acknowledgedAt === null);
    this.muteSignal.set({
      until: Date.now() + MUTE_MS,
      alertIds: new Set(ringing.map((a) => a.alertId)),
    });
  }

  cancelMute(): void {
    this.muteSignal.set(null);
  }

  private sync(kind: SoundKind | null): void {
    if (kind === this.playing) return;
    if (this.playing) {
      const previous = this.player(this.playing);
      previous.pause();
      previous.currentTime = 0;
    }
    this.playing = kind;
    if (!kind || this.blockedSignal()) return;
    void this.player(kind)
      .play()
      .catch(() => {
        // Autoplay was refused: say so instead of pretending the alarm is audible.
        this.blockedSignal.set(true);
        this.playing = null;
      });
  }

  private player(kind: SoundKind): HTMLAudioElement {
    let player = this.players.get(kind);
    if (!player) {
      player = new Audio(FILES[kind]);
      player.loop = true;
      player.preload = 'auto';
      this.players.set(kind, player);
    }
    return player;
  }
}
