import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService } from './api.service.js';
import { RealtimeService } from './realtime.service.js';
import type { Alarm, MonitorSummary, Reading } from './types.js';

/**
 * How long without a reading before a monitor is shown as silent rather than live.
 * At 5 messages per second, 6 s is far beyond any normal hiccup.
 */
const SIGNAL_LOST_MS = 6_000;

export type MonitorStatus = 'alarm' | 'technical' | 'stopped' | 'signal-lost' | 'stable';

export interface MonitorView extends MonitorSummary {
  status: MonitorStatus;
  secondsSinceLastReading: number | null;
  sparkSpo2: number[];
  sparkTemperature: number[];
}

@Injectable({ providedIn: 'root' })
export class MonitoringStore {
  private readonly api = inject(ApiService);
  private readonly realtime = inject(RealtimeService);

  private readonly monitorsMap = signal(new Map<string, MonitorSummary>());
  private readonly alarmsMap = signal(new Map<string, Alarm>());
  private readonly sparks = new Map<string, { spo2: number[]; temperature: number[] }>();
  private readonly nowSignal = signal(Date.now());
  /**
   * The server clock minus the browser clock. Freshness is judged on server timestamps, so a
   * browser whose clock is off by a minute must not declare every monitor silent.
   */
  private readonly clockOffset = signal(0);
  private readonly loadingSignal = signal(true);
  private readonly errorSignal = signal<string | null>(null);

  readonly connected = this.realtime.connected;
  readonly loading = this.loadingSignal.asReadonly();
  readonly error = this.errorSignal.asReadonly();
  readonly now = this.nowSignal.asReadonly();

  readonly alarms = computed(() => [...this.alarmsMap().values()]);
  readonly activeAlarms = computed(() =>
    this.alarms()
      .filter((a) => a.active)
      .sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'critical' ? -1 : 1)),
  );

  /** Patients in alarm first, as the mockups require. */
  readonly monitors = computed<MonitorView[]>(() => {
    const now = this.nowSignal();
    const byMonitor = new Map<string, Alarm[]>();
    for (const alarm of this.alarms()) {
      if (!alarm.active) continue;
      byMonitor.set(alarm.monitorId, [...(byMonitor.get(alarm.monitorId) ?? []), alarm]);
    }
    const rank: Record<MonitorStatus, number> = {
      alarm: 0, technical: 1, 'signal-lost': 2, stopped: 3, stable: 4,
    };
    return [...this.monitorsMap().values()]
      .map((m) => this.toView(m, byMonitor.get(m.monitorId) ?? [], now))
      .sort((a, b) => rank[a.status] - rank[b.status] || a.bedLabel.localeCompare(b.bedLabel));
  });

  readonly counters = computed(() => {
    const monitors = this.monitors();
    const active = this.activeAlarms();
    return {
      total: monitors.length,
      running: monitors.filter((m) => m.running).length,
      stopped: monitors.filter((m) => !m.running).length,
      inAlarm: monitors.filter((m) => m.status === 'alarm' || m.status === 'technical').length,
      stable: monitors.filter((m) => m.status === 'stable').length,
      criticalAlarms: active.filter((a) => a.severity === 'critical').length,
      technicalAlarms: active.filter((a) => a.type === 'technical').length,
      missingMessages: monitors.reduce((sum, m) => sum + m.missingMessages, 0),
      lastSeenSeconds: Math.min(
        ...monitors.map((m) => m.secondsSinceLastReading ?? Number.POSITIVE_INFINITY),
      ),
    };
  });

  start(): void {
    // Connect first, then load the snapshot: the other order leaves a hole between the two.
    this.realtime.connect({
      onConnect: () => void this.refresh(),
      on: (event, payload) => this.apply(event, payload),
    });
    void this.refresh();
    setInterval(() => this.nowSignal.set(Date.now()), 1000);
  }

  /** Full REST snapshot: everything the UI shows can always be rebuilt from it. */
  async refresh(): Promise<void> {
    try {
      const [monitors, alarms] = await Promise.all([
        firstValueFrom(this.api.monitors()),
        firstValueFrom(this.api.alarms('all')),
      ]);
      this.clockOffset.set(Date.parse(monitors.serverTime) - Date.now());
      for (const monitor of monitors.monitors) {
        // Seed the trend from REST so a card is never blank while waiting for events.
        if (monitor.sparkSpo2.length || monitor.sparkTemperature.length) {
          this.sparks.set(monitor.monitorId, {
            spo2: [...monitor.sparkSpo2],
            temperature: [...monitor.sparkTemperature],
          });
        }
      }
      this.monitorsMap.set(new Map(monitors.monitors.map((m) => [m.monitorId, m])));
      this.alarmsMap.set(new Map(alarms.alarms.map((a) => [a.alertId, a])));
      this.errorSignal.set(null);
    } catch (error) {
      this.errorSignal.set(error instanceof Error ? error.message : 'Erreur');
    } finally {
      this.loadingSignal.set(false);
    }
  }

  private apply(event: string, payload: unknown): void {
    if (event === 'reading.created') {
      const reading = payload as Reading & { monitorId: string };
      this.monitorsMap.update((map) => {
        const current = map.get(reading.monitorId);
        if (!current) return map;
        // Ignore a reading older than the one displayed: after an outage the broker replays
        // its backlog, and a stale value must never overwrite a fresh one.
        if (current.measuredAt && reading.measuredAt <= current.measuredAt) return map;
        const next = new Map(map);
        next.set(reading.monitorId, {
          ...current,
          spo2: reading.spo2,
          temperature: reading.temperature,
          measuredAt: reading.measuredAt,
          lastSeenAt: new Date().toISOString(),
          lastSequence: reading.sequence,
        });
        return next;
      });
      this.pushSpark(reading);
      return;
    }
    if (event === 'alarm.changed') {
      const alarm = payload as Partial<Alarm> & { alertId?: string };
      // A partial event only tells us something moved: reload rather than guess.
      if (alarm.alertId && alarm.raisedAt) {
        this.alarmsMap.update((map) => new Map(map).set(alarm.alertId!, alarm as Alarm));
      } else {
        void this.refresh();
      }
      return;
    }
    if (event === 'monitor.changed' || event === 'command.changed' || event === 'gap.detected') {
      void this.refresh();
    }
  }

  private pushSpark(reading: Reading & { monitorId: string }): void {
    const spark = this.sparks.get(reading.monitorId) ?? { spo2: [], temperature: [] };
    if (reading.spo2 !== null) spark.spo2 = [...spark.spo2, reading.spo2].slice(-60);
    if (reading.temperature !== null) spark.temperature = [...spark.temperature, reading.temperature].slice(-60);
    this.sparks.set(reading.monitorId, spark);
  }

  private toView(monitor: MonitorSummary, alarms: Alarm[], now: number): MonitorView {
    // lastSeenAt is the server's own clock; the offset makes it comparable here.
    const serverNow = now + this.clockOffset();
    const age = monitor.lastSeenAt ? serverNow - Date.parse(monitor.lastSeenAt) : null;
    const spark = this.sparks.get(monitor.monitorId) ?? { spo2: [], temperature: [] };
    let status: MonitorStatus = 'stable';
    if (alarms.some((a) => a.severity === 'critical')) status = 'alarm';
    else if (alarms.some((a) => a.type === 'technical')) status = 'technical';
    else if (!monitor.running) status = 'stopped';
    else if (age === null || age > SIGNAL_LOST_MS) status = 'signal-lost';
    return {
      ...monitor,
      status,
      secondsSinceLastReading: age === null ? null : Math.max(0, Math.floor(age / 1000)),
      sparkSpo2: spark.spo2,
      sparkTemperature: spark.temperature,
    };
  }
}

