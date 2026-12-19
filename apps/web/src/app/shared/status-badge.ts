import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { MonitorStatus } from '../core/monitoring.store.js';

/** Severity is carried by an icon AND a word, never by colour alone. */
@Component({
  selector: 'app-status-badge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="badge" [class]="status()"><span aria-hidden="true">{{ icon() }}</span>{{ label() }}</span>`,
  styles: [`
    .badge {
      display: inline-flex; align-items: center; gap: 6px; padding: 3px 10px;
      border-radius: var(--radius-pill, 999px); font-size: 12px; font-weight: 600;
      border: 1px solid transparent; white-space: nowrap;
    }
    .alarm   { background: var(--color-alarm-soft); color: var(--color-alarm); border-color: var(--color-alarm); }
    .technical { background: var(--color-technical-soft); color: var(--color-technical); border-color: var(--color-technical); }
    .stable  { background: var(--color-stable-soft); color: var(--color-stable); }
    .stopped, .signal-lost { background: var(--color-stopped-soft); color: var(--color-stopped); }
  `],
})
export class StatusBadge {
  readonly status = input.required<MonitorStatus>();

  readonly label = computed(() => LABELS[this.status()]);
  readonly icon = computed(() => ICONS[this.status()]);
}

const LABELS: Record<MonitorStatus, string> = {
  alarm: 'Alarme',
  technical: 'Capteur débranché',
  stable: 'Stable',
  stopped: 'Envoi arrêté',
  'signal-lost': 'Signal perdu',
};

const ICONS: Record<MonitorStatus, string> = {
  alarm: '⚠', technical: '⚡', stable: '●', stopped: '■', 'signal-lost': '⌀',
};
