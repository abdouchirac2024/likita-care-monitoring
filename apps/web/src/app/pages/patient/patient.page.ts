import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '../../core/api.service.js';
import { MonitoringStore } from '../../core/monitoring.store.js';
import type { Alarm, MonitorEvent, Parameter, PeriodKey, Reading, Stats } from '../../core/types.js';
import { AcknowledgeDialog } from '../../shared/acknowledge-dialog.js';
import { VitalChart, type AlarmMarker, type ChartThreshold } from '../../shared/vital-chart.js';
import { PARAMETER_LABEL, UNIT, clock, duration, elapsed, shortClock, thresholdLabel, vital } from '../../shared/format.js';

const PERIOD_MS: Record<PeriodKey, number> = { '1min': 60_000, '15min': 900_000, '1h': 3_600_000 };

@Component({
  selector: 'app-patient',
  imports: [RouterLink, VitalChart, AcknowledgeDialog],
  templateUrl: './patient.page.html',
  styleUrl: './patient.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PatientPage {
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly store = inject(MonitoringStore);

  private readonly routeId = toSignal(this.route.paramMap, { initialValue: null });

  protected readonly period = signal<PeriodKey>('15min');
  protected readonly follow = signal(true);
  protected readonly showMarkers = signal(true);
  protected readonly showZone = signal(true);
  protected readonly readings = signal<Reading[]>([]);
  protected readonly stats = signal<Record<Parameter, Stats> | null>(null);
  protected readonly events = signal<MonitorEvent[]>([]);
  protected readonly dialogAlarm = signal<Alarm | null>(null);
  protected readonly draftThresholds = signal<Record<string, number>>({});
  protected readonly commandFeedback = signal<string | null>(null);
  protected readonly loadingChart = signal(true);

  protected readonly vital = vital;
  protected readonly clock = clock;
  protected readonly shortClock = shortClock;
  protected readonly elapsed = elapsed;
  protected readonly duration = duration;
  protected readonly thresholdLabel = thresholdLabel;
  protected readonly parameterLabel = PARAMETER_LABEL;
  protected readonly unit = UNIT;
  protected readonly periods: PeriodKey[] = ['1min', '15min', '1h'];
  protected readonly chartParameters: Parameter[] = ['spo2', 'temperature'];

  /** Declared here, typed, rather than inline in the template where it would widen to string. */
  protected readonly thresholdRows: Array<{
    parameter: Parameter; operator: 'lt' | 'gt'; label: string;
    min: number; max: number; step: number; decimals: number;
  }> = [
    { parameter: 'spo2', operator: 'lt', label: 'SpO2 · alarme si <', min: 70, max: 100, step: 1, decimals: 0 },
    { parameter: 'temperature', operator: 'lt', label: 'Température · alarme si <', min: 30, max: 37, step: 0.1, decimals: 1 },
    { parameter: 'temperature', operator: 'gt', label: 'Température · alarme si >', min: 37, max: 42, step: 0.1, decimals: 1 },
  ];

  /** Route id, else the first monitor in alarm, else the first one: never an empty screen. */
  protected readonly monitor = computed(() => {
    const monitors = this.store.monitors();
    const id = this.routeId()?.get('monitorId');
    return monitors.find((m) => m.monitorId === id) ?? monitors[0] ?? null;
  });

  /** A stable string: the monitor object is rebuilt every second and would retrigger effects. */
  protected readonly monitorId = computed(() => this.monitor()?.monitorId ?? null);

  protected readonly monitorAlarms = computed(() =>
    this.store.alarms().filter((a) => a.monitorId === this.monitor()?.monitorId),
  );
  protected readonly activeAlarm = computed(() =>
    this.monitorAlarms()
      .filter((a) => a.active)
      .sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'critical' ? -1 : 1))[0] ?? null,
  );

  protected readonly markers = computed<AlarmMarker[]>(() =>
    this.monitorAlarms()
      .filter((a) => a.type === 'threshold')
      .map((a, index) => ({
        at: Date.parse(a.raisedAt),
        severity: a.severity,
        acknowledged: a.acknowledgedAt !== null,
        index: index + 1,
      })),
  );

  /** Last hour, for the alarm timeline at the bottom of the screen. */
  protected readonly timeline = computed(() => {
    const now = this.store.now();
    const from = now - 3_600_000;
    return this.monitorAlarms()
      .filter((a) => Date.parse(a.clearedAt ?? new Date(now).toISOString()) >= from)
      .map((a) => {
        const start = Math.max(Date.parse(a.raisedAt), from);
        const end = a.clearedAt ? Date.parse(a.clearedAt) : now;
        return {
          alertId: a.alertId,
          left: ((start - from) / 3_600_000) * 100,
          width: Math.max(((end - start) / 3_600_000) * 100, 0.6),
          kind: a.type === 'technical' ? 'technical' : 'critical',
          label: `${this.parameterLabel[a.parameter]} ${this.shortClock(a.raisedAt)}`,
        };
      });
  });

  protected readonly thresholdsFor = (parameter: Parameter): ChartThreshold[] =>
    (this.monitor()?.thresholds ?? [])
      .filter((t) => t.parameter === parameter)
      .map((t) => ({ value: t.value, operator: t.operator }));

  /** Preview lines: only the thresholds the user has actually moved. */
  protected readonly previewFor = (parameter: Parameter): ChartThreshold[] => {
    const draft = this.draftThresholds();
    return (['lt', 'gt'] as const)
      .filter((operator) => draft[`${parameter}-${operator}`] !== undefined)
      .filter((operator) => draft[`${parameter}-${operator}`] !== this.currentThreshold(parameter, operator))
      .map((operator) => ({ value: draft[`${parameter}-${operator}`]!, operator }));
  };

  protected readonly hasDraft = computed(() => {
    const draft = this.draftThresholds();
    return Object.entries(draft).some(([key, value]) => {
      const [parameter, operator] = key.split('-') as [Parameter, 'lt' | 'gt'];
      return value !== this.currentThreshold(parameter, operator);
    });
  });

  constructor() {
    effect(() => {
      const monitorId = this.monitorId();
      const period = this.period();
      if (!monitorId) return;
      void this.loadChart(monitorId, period);
    });
    // Live follow: refresh the window on a timer rather than redrawing on every message,
    // which would repaint 25 times a second for no visible gain.
    setInterval(() => {
      const monitorId = this.monitorId();
      if (monitorId && this.follow()) void this.loadChart(monitorId, this.period(), true);
    }, 1000);
  }

  protected setPeriod(period: PeriodKey): void {
    this.period.set(period);
  }

  protected toggle(which: 'follow' | 'markers' | 'zone'): void {
    if (which === 'follow') this.follow.update((v) => !v);
    if (which === 'markers') this.showMarkers.update((v) => !v);
    if (which === 'zone') this.showZone.update((v) => !v);
  }

  protected selectMonitor(event: Event): void {
    void this.router.navigate(['/patients', (event.target as HTMLSelectElement).value]);
  }

  protected currentThreshold(parameter: Parameter, operator: 'lt' | 'gt'): number | null {
    return this.monitor()?.thresholds.find((t) => t.parameter === parameter && t.operator === operator)?.value ?? null;
  }

  protected draftValue(parameter: Parameter, operator: 'lt' | 'gt'): number | null {
    return this.draftThresholds()[`${parameter}-${operator}`] ?? this.currentThreshold(parameter, operator);
  }

  protected onThresholdInput(parameter: Parameter, operator: 'lt' | 'gt', event: Event): void {
    const value = Number((event.target as HTMLInputElement).value);
    if (Number.isNaN(value)) return;
    this.draftThresholds.update((draft) => ({ ...draft, [`${parameter}-${operator}`]: value }));
  }

  protected cancelDraft(): void {
    this.draftThresholds.set({});
  }

  /** Nothing leaves for the monitor until "Appliquer": the preview is local only. */
  protected applyDraft(): void {
    const monitor = this.monitor();
    if (!monitor) return;
    this.commandFeedback.set(null);
    for (const [key, value] of Object.entries(this.draftThresholds())) {
      const [parameter, operator] = key.split('-') as [Parameter, 'lt' | 'gt'];
      if (value === this.currentThreshold(parameter, operator)) continue;
      this.api
        .sendCommand({
          id: crypto.randomUUID(),
          monitorId: monitor.monitorId,
          payload: { command: 'set-threshold', parameter, operator, value },
          requestedBy: 'H. Issa',
        })
        .subscribe({
          next: () => this.reloadEvents(),
          error: (error: Error) => this.commandFeedback.set(error.message),
        });
    }
    this.draftThresholds.set({});
  }

  protected toggleSending(): void {
    const monitor = this.monitor();
    if (!monitor) return;
    this.commandFeedback.set(null);
    this.api
      .sendCommand({
        id: crypto.randomUUID(),
        monitorId: monitor.monitorId,
        payload: { command: monitor.running ? 'stop' : 'start' },
        requestedBy: 'H. Issa',
      })
      .subscribe({
        next: () => this.reloadEvents(),
        error: (error: Error) => this.commandFeedback.set(error.message),
      });
  }

  protected openDialog(): void {
    this.dialogAlarm.set(this.activeAlarm());
  }

  protected onDialogClosed(alarm: Alarm | null): void {
    this.dialogAlarm.set(null);
    if (alarm) {
      void this.store.refresh();
      this.reloadEvents();
    }
  }

  protected alarmAge(raisedAt: string): string {
    return this.duration(Math.floor((this.store.now() - Date.parse(raisedAt)) / 1000));
  }

  /** Number of times this alarm condition fired inside the selected window. */
  protected episodesInWindow(): number {
    const from = this.store.now() - PERIOD_MS[this.period()];
    return this.monitorAlarms().filter((a) => Date.parse(a.raisedAt) >= from).length;
  }

  protected eventLabel(event: MonitorEvent): string {
    const data = event.data;
    switch (event.kind) {
      case 'alarm.raised':
        return `Alarme ${this.parameterLabel[String(data['parameter'])]} ${String(data['message'] ?? '')}`;
      case 'alarm.cleared':
        return `Alarme ${this.parameterLabel[String(data['parameter'])]} terminée · ${this.duration(Number(data['durationSeconds'] ?? 0))}`;
      case 'alarm.acknowledged':
        return `Alarme ${this.parameterLabel[String(data['parameter'])]} acquittée par ${String(data['by'] ?? '')}`;
      case 'gap.detected':
        return `Données manquantes : séquences ${String(data['from'])} → ${String(data['to'])}`;
      default:
        return `Commande ${String(data['type'] ?? '')} · ${String(data['status'] ?? '')}`;
    }
  }

  protected eventDetail(event: MonitorEvent): string | null {
    const data = event.data;
    if (event.kind === 'alarm.acknowledged' && data['reason']) {
      return `Motif : ${String(data['reason'])}${data['comment'] ? ' · ' + String(data['comment']) : ''}`;
    }
    if (event.kind.startsWith('command.')) {
      return data['confirmedAt'] ? 'Confirmée par le moniteur' : 'En attente de confirmation';
    }
    if (event.kind === 'alarm.raised') {
      return data['source'] === 'reconciled' ? 'Détectée à la reconnexion (message non reçu)' : null;
    }
    return null;
  }

  protected eventIcon(kind: string): string {
    if (kind === 'alarm.raised') return '⚠';
    if (kind === 'alarm.cleared') return '✓';
    if (kind === 'alarm.acknowledged') return '✓';
    if (kind === 'gap.detected') return '⌀';
    return '➤';
  }

  private async loadChart(monitorId: string, period: PeriodKey, silent = false): Promise<void> {
    if (!silent) this.loadingChart.set(true);
    try {
      const [readings, stats] = await Promise.all([
        firstValueFrom(this.api.readings(monitorId, period)),
        firstValueFrom(this.api.stats(monitorId, period)),
      ]);
      this.readings.set(readings.readings);
      this.stats.set(stats.stats);
      if (!silent) this.reloadEvents();
    } catch {
      // The page keeps the values it already has rather than blanking out.
    } finally {
      this.loadingChart.set(false);
    }
  }

  private reloadEvents(): void {
    const monitor = this.monitor();
    if (!monitor) return;
    this.api.events(monitor.monitorId).subscribe({
      next: (result) => this.events.set(result.events),
      error: () => undefined,
    });
  }
}

