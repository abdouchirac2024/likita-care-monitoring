import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * Tiny inline SVG trend, as drawn on the overview cards. No charting library: the shape is
 * three lines of maths and stays fully controlled.
 */
@Component({
  selector: 'app-sparkline',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg [attr.viewBox]="'0 0 100 ' + height()" preserveAspectRatio="none" aria-hidden="true">
      @if (threshold() !== null) {
        <line x1="0" [attr.y1]="thresholdY()" x2="100" [attr.y2]="thresholdY()"
              stroke="var(--color-chart-threshold)" stroke-width="0.8" stroke-dasharray="2 2" opacity="0.7" />
      }
      @if (points().length > 1) {
        <polyline [attr.points]="path()" fill="none" [attr.stroke]="color()" stroke-width="1.6"
                  stroke-linejoin="round" stroke-linecap="round" />
      }
    </svg>
  `,
  styles: [`
    :host { display: block; }
    svg { width: 100%; height: 100%; display: block; }
  `],
})
export class Sparkline {
  readonly points = input<number[]>([]);
  readonly color = input('var(--color-chart-spo2)');
  readonly threshold = input<number | null>(null);
  readonly height = input(28);

  private bounds(): { min: number; max: number } {
    const values = [...this.points()];
    const threshold = this.threshold();
    if (threshold !== null) values.push(threshold);
    const min = Math.min(...values);
    const max = Math.max(...values);
    // A flat line would divide by zero; give it a little room instead.
    return max - min < 0.5 ? { min: min - 0.5, max: max + 0.5 } : { min, max };
  }

  private y(value: number): number {
    const { min, max } = this.bounds();
    const h = this.height();
    return h - ((value - min) / (max - min)) * (h - 4) - 2;
  }

  thresholdY(): number {
    const threshold = this.threshold();
    return threshold === null ? 0 : this.y(threshold);
  }

  path(): string {
    const values = this.points();
    const step = 100 / Math.max(values.length - 1, 1);
    return values.map((v, i) => `${(i * step).toFixed(2)},${this.y(v).toFixed(2)}`).join(' ');
  }
}
