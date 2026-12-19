import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ApiService } from '../../core/api.service.js';
import { MonitoringStore, type MonitorView } from '../../core/monitoring.store.js';
import type { Alarm, DeviceCommand } from '../../core/types.js';
import { AcknowledgeDialog } from '../../shared/acknowledge-dialog.js';
import { PARAMETER_LABEL, UNIT, clock, duration, thresholdLabel, vital } from '../../shared/format.js';

type Tab = 'all' | 'active' | 'critical' | 'technical';

@Component({
  selector: 'app-alarms',
  imports: [AcknowledgeDialog],
  templateUrl: './alarms.page.html',
  styleUrl: './alarms.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AlarmsPage {
  private readonly api = inject(ApiService);
  protected readonly store = inject(MonitoringStore);

  protected readonly tab = signal<Tab>('all');
  protected readonly dialogAlarm = signal<Alarm | null>(null);
  protected readonly commands = signal<DeviceCommand[]>([]);
  protected readonly drafts = signal(new Map<string, Record<string, number>>());
  protected readonly feedback = signal<string | null>(null);

  protected readonly vital = vital;
  protected readonly clock = clock;
  protected readonly duration = duration;
  protected readonly thresholdLabel = thresholdLabel;
  protected readonly parameterLabel = PARAMETER_LABEL;
  protected readonly unit = UNIT;

  protected readonly counts = computed(() => {
    const alarms = this.store.alarms();
    return {
      all: alarms.length,
      active: alarms.filter((a) => a.active).length,
      critical: alarms.filter((a) => a.severity === 'critical').length,
      technical: alarms.filter((a) => a.type === 'technical').length,
    };
  });

  protected readonly rows = computed(() => {
    const tab = this.tab();
    return this.store
      .alarms()
      .filter((a) =>
        tab === 'active' ? a.active
        : tab === 'critical' ? a.severity === 'critical'
        : tab === 'technical' ? a.type === 'technical'
        : true,
      )
      .sort((a, b) => Number(b.active) - Number(a.active) || b.raisedAt.localeCompare(a.raisedAt));
  });

  constructor() {
    this.reloadCommands();
    setInterval(() => this.reloadCommands(), 3000);
  }

  protected setTab(tab: Tab): void {
    this.tab.set(tab);
  }

  protected elapsedOf(alarm: Alarm): string {
    const end = alarm.clearedAt ? Date.parse(alarm.clearedAt) : this.store.now();
    return this.duration(Math.floor((end - Date.parse(alarm.raisedAt)) / 1000));
  }

  protected openDialog(alarm: Alarm): void {
    this.dialogAlarm.set(alarm);
  }

  protected onDialogClosed(alarm: Alarm | null): void {
    this.dialogAlarm.set(null);
    if (alarm) void this.store.refresh();
  }

  /** Pending command for a monitor: the row shows "En attente…" until the simulator confirms. */
  protected pendingFor(monitorId: string): DeviceCommand | undefined {
    return this.commands().find(
      (c) => c.monitorId === monitorId && (c.status === 'PENDING' || c.status === 'SENT'),
    );
  }

  protected thresholdOf(monitor: MonitorView, parameter: string, operator: string): number | null {
    return monitor.thresholds.find((t) => t.parameter === parameter && t.operator === operator)?.value ?? null;
  }

  protected draft(monitor: MonitorView, key: string, fallback: number | null): number | null {
    return this.drafts().get(monitor.monitorId)?.[key] ?? fallback;
  }

  protected onDraft(monitorId: string, key: string, event: Event): void {
    const value = Number((event.target as HTMLInputElement).value);
    if (Number.isNaN(value)) return;
    this.drafts.update((map) => {
      const next = new Map(map);
      next.set(monitorId, { ...(next.get(monitorId) ?? {}), [key]: value });
      return next;
    });
  }

  protected applyThreshold(monitorId: string, parameter: string, operator: string, value: number | null): void {
    if (value === null) return;
    this.send(monitorId, { command: 'set-threshold', parameter, operator, value });
  }

  protected toggleSending(monitor: MonitorView): void {
    this.send(monitor.monitorId, { command: monitor.running ? 'stop' : 'start' });
  }

  private send(monitorId: string, payload: Record<string, unknown>): void {
    this.feedback.set(null);
    this.api
      .sendCommand({ id: crypto.randomUUID(), monitorId, payload, requestedBy: 'H. Issa' })
      .subscribe({
        next: () => this.reloadCommands(),
        error: (error: Error) => this.feedback.set(error.message),
      });
  }

  private reloadCommands(): void {
    this.api.commands().subscribe({
      next: (commands) => this.commands.set(commands),
      error: () => undefined, // the page stays usable without the command list
    });
  }

  /** Export of what is on screen, built client-side: no extra endpoint to secure. */
  protected exportCsv(): void {
    const header = ['etat', 'debut', 'moniteur', 'patient', 'parametre', 'valeur', 'seuil', 'duree', 'acquittee_par'];
    const lines = this.rows().map((a) => [
      a.active ? 'active' : 'terminee',
      a.raisedAt,
      a.monitorId,
      a.patientId,
      a.parameter,
      a.raisedValue ?? '',
      this.thresholdLabel(a.parameter, a.operator, a.threshold),
      this.elapsedOf(a),
      a.acknowledgedBy ?? '',
    ]);
    const csv = [header, ...lines].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `alarmes-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }
}
