import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MonitoringStore, type MonitorStatus, type MonitorView } from '../../core/monitoring.store.js';
import { Sparkline } from '../../shared/sparkline.js';
import { StatusBadge } from '../../shared/status-badge.js';
import { PARAMETER_LABEL, elapsed, duration, thresholdLabel, vital } from '../../shared/format.js';

type Filter = 'all' | 'alarm' | 'stable' | 'stopped';

@Component({
  selector: 'app-overview',
  imports: [RouterLink, Sparkline, StatusBadge],
  templateUrl: './overview.page.html',
  styleUrl: './overview.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OverviewPage {
  protected readonly store = inject(MonitoringStore);
  protected readonly filter = signal<Filter>('all');
  protected readonly search = signal('');

  protected readonly vital = vital;
  protected readonly elapsed = elapsed;
  protected readonly duration = duration;
  protected readonly thresholdLabel = thresholdLabel;
  protected readonly parameterLabel = PARAMETER_LABEL;

  protected readonly counters = this.store.counters;
  protected readonly activeAlarms = this.store.activeAlarms;

  protected readonly visible = computed(() => {
    const term = this.search().trim().toLowerCase();
    const filter = this.filter();
    return this.store.monitors().filter((m) => {
      if (filter === 'alarm' && m.status !== 'alarm' && m.status !== 'technical') return false;
      if (filter === 'stable' && m.status !== 'stable') return false;
      if (filter === 'stopped' && m.status !== 'stopped') return false;
      if (!term) return true;
      return (
        m.bedLabel.toLowerCase().includes(term) ||
        m.patientId.toLowerCase().includes(term) ||
        m.monitorId.toLowerCase().includes(term)
      );
    });
  });

  protected setFilter(value: Filter): void {
    this.filter.set(value);
  }

  protected onSearch(event: Event): void {
    this.search.set((event.target as HTMLInputElement).value);
  }

  /** The coloured banner on an alarming card, with the same wording as the mockup. */
  protected banner(monitor: MonitorView): { text: string; kind: MonitorStatus } | null {
    const alarm = this.activeAlarms().find((a) => a.monitorId === monitor.monitorId);
    if (!alarm) return null;
    const since = this.duration(
      Math.floor((this.store.now() - Date.parse(alarm.raisedAt)) / 1000),
    );
    const label =
      alarm.type === 'technical'
        ? `Capteur ${this.parameterLabel[alarm.parameter]} débranché`
        : `${this.parameterLabel[alarm.parameter]} ${this.vital(alarm.raisedValue, alarm.parameter === 'temperature' ? 1 : 0)} ${alarm.parameter === 'spo2' ? '%' : '°C'} ${this.thresholdLabel(alarm.parameter, alarm.operator, alarm.threshold)}`;
    return { text: `${label} · depuis ${since}`, kind: alarm.type === 'technical' ? 'technical' : 'alarm' };
  }

  protected alarmAge(raisedAt: string): string {
    return this.duration(Math.floor((this.store.now() - Date.parse(raisedAt)) / 1000));
  }

  protected spo2Threshold(monitor: MonitorView): number | null {
    return monitor.thresholds.find((t) => t.parameter === 'spo2' && t.operator === 'lt')?.value ?? null;
  }

  protected temperatureThreshold(monitor: MonitorView): number | null {
    return monitor.thresholds.find((t) => t.parameter === 'temperature' && t.operator === 'gt')?.value ?? null;
  }
}
