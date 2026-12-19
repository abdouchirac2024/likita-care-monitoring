import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import type { Reading } from '../core/types.js';
import { clock, vital } from './format.js';

export interface ChartThreshold {
  value: number;
  operator: 'lt' | 'gt';
}

export interface AlarmMarker {
  at: number; // epoch ms
  severity: 'critical' | 'warning';
  acknowledged: boolean;
  index: number; // alarm number within the window, shown in the tooltip
}

interface Point {
  x: number;
  y: number;
  value: number;
  at: number;
}

const W = 1000;
const H = 260;
const PAD = { top: 12, right: 12, bottom: 24, left: 42 };

/**
 * Hand-drawn SVG rather than a charting library: the mockup needs a threshold line, a shaded
 * out-of-range band, alarm markers and a hover cursor, and all four are a few lines of maths.
 * It also keeps the bundle small and every pixel explainable.
 */
@Component({
  selector: 'app-vital-chart',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './vital-chart.html',
  styleUrl: './vital-chart.scss',
})
export class VitalChart {
  readonly readings = input<Reading[]>([]);
  readonly parameter = input.required<'spo2' | 'temperature'>();
  readonly thresholds = input<ChartThreshold[]>([]);
  /** Preview value shown before the threshold is actually sent to the monitor. */
  readonly previewThresholds = input<ChartThreshold[]>([]);
  readonly markers = input<AlarmMarker[]>([]);
  readonly showMarkers = input(true);
  readonly showZone = input(true);
  readonly color = input('var(--color-chart-spo2)');

  protected readonly hover = signal<Point | null>(null);
  protected readonly W = W;
  protected readonly H = H;
  protected readonly PAD = PAD;
  protected readonly clock = clock;

  private readonly values = computed(() =>
    this.readings()
      .map((r) => ({ at: Date.parse(r.measuredAt), value: this.parameter() === 'spo2' ? r.spo2 : r.temperature }))
      .filter((p): p is { at: number; value: number } => p.value !== null),
  );

  protected readonly scale = computed(() => {
    const values = this.values();
    const all = [
      ...values.map((v) => v.value),
      ...this.thresholds().map((t) => t.value),
      ...this.previewThresholds().map((t) => t.value),
    ];
    if (all.length === 0) return { min: 0, max: 1, from: 0, to: 1 };
    const rawMin = Math.min(...all);
    const rawMax = Math.max(...all);
    const margin = Math.max((rawMax - rawMin) * 0.15, this.parameter() === 'spo2' ? 2 : 0.5);
    return {
      min: rawMin - margin,
      max: rawMax + margin,
      from: values[0]?.at ?? 0,
      to: values[values.length - 1]?.at ?? 1,
    };
  });

  protected readonly points = computed<Point[]>(() => {
    const { min, max, from, to } = this.scale();
    const span = Math.max(to - from, 1);
    return this.values().map((v) => ({
      x: PAD.left + ((v.at - from) / span) * (W - PAD.left - PAD.right),
      y: this.y(v.value, min, max),
      value: v.value,
      at: v.at,
    }));
  });

  protected readonly line = computed(() =>
    this.points().map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' '),
  );

  protected readonly last = computed(() => this.points().at(-1) ?? null);

  protected readonly decimals = computed(() => (this.parameter() === 'temperature' ? 1 : 0));
  protected readonly unit = computed(() => (this.parameter() === 'spo2' ? '%' : '°C'));

  /** Horizontal grid labels, four of them, in the data's own units. */
  protected readonly ticks = computed(() => {
    const { min, max } = this.scale();
    return [0, 1, 2, 3].map((i) => {
      const value = min + ((max - min) * i) / 3;
      return { value, label: vital(value, this.decimals()), y: this.y(value, min, max) };
    });
  });

  protected readonly timeTicks = computed(() => {
    const { from, to } = this.scale();
    const span = Math.max(to - from, 1);
    return [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({
      x: PAD.left + ratio * (W - PAD.left - PAD.right),
      label: ratio === 1 ? 'maintenant' : clock(new Date(from + ratio * span).toISOString()).slice(0, 5),
      // The first and last labels hug the edges, otherwise they are clipped by the viewBox.
      anchor: ratio === 0 ? 'start' : ratio === 1 ? 'end' : 'middle',
    }));
  });

  /** The band where a value would be in alarm, so the normal zone reads at a glance. */
  protected readonly zones = computed(() => {
    const { min, max } = this.scale();
    return this.thresholds().map((t) => {
      const edge = this.y(t.value, min, max);
      return t.operator === 'lt'
        ? { y: edge, height: Math.max(this.y(min, min, max) - edge, 0) }
        : { y: this.y(max, min, max), height: Math.max(edge - this.y(max, min, max), 0) };
    });
  });

  protected readonly markerLines = computed(() => {
    const { from, to } = this.scale();
    const span = Math.max(to - from, 1);
    return this.markers()
      .filter((m) => m.at >= from && m.at <= to)
      .map((m) => ({ ...m, x: PAD.left + ((m.at - from) / span) * (W - PAD.left - PAD.right) }));
  });

  protected thresholdY(value: number): number {
    const { min, max } = this.scale();
    return this.y(value, min, max);
  }

  protected onMove(event: MouseEvent): void {
    const points = this.points();
    if (points.length === 0) return;
    const svg = event.currentTarget as SVGSVGElement;
    const rect = svg.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * W;
    let closest = points[0]!;
    for (const point of points) {
      if (Math.abs(point.x - x) < Math.abs(closest.x - x)) closest = point;
    }
    this.hover.set(closest);
  }

  protected onLeave(): void {
    this.hover.set(null);
  }

  /** Tooltip is flipped near the right edge so it never leaves the chart. */
  protected tooltipX(x: number): number {
    return Math.min(Math.max(x + 8, PAD.left), W - 180);
  }

  protected hoverTime(at: number): string {
    return clock(new Date(at).toISOString());
  }

  protected hoverLabel(point: Point): string {
    return `${vital(point.value, this.decimals())} ${this.unit()}`;
  }

  protected markerAt(point: Point): AlarmMarker | undefined {
    return this.markers().find((m) => Math.abs(m.at - point.at) < 1500);
  }

  private y(value: number, min: number, max: number): number {
    const usable = H - PAD.top - PAD.bottom;
    return PAD.top + usable - ((value - min) / Math.max(max - min, 0.001)) * usable;
  }
}
