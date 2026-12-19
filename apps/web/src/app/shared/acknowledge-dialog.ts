import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { ApiService } from '../core/api.service.js';
import { ACK_REASONS, type Alarm } from '../core/types.js';
import { PARAMETER_LABEL, UNIT, clock, duration, thresholdLabel, vital } from './format.js';

/**
 * Acknowledging silences the sound. It does NOT resolve the alarm — the modal says so,
 * because a caregiver who believes the opposite stops watching a patient who is still at risk.
 */
@Component({
  selector: 'app-acknowledge-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './acknowledge-dialog.html',
  styleUrl: './acknowledge-dialog.scss',
})
export class AcknowledgeDialog {
  private readonly api = inject(ApiService);

  readonly alarm = input.required<Alarm>();
  readonly now = input<number>(Date.now());
  readonly closed = output<Alarm | null>();

  protected readonly reasons = ACK_REASONS;
  protected readonly reason = signal<string | null>(null);
  protected readonly comment = signal('');
  protected readonly caregiver = signal('H. Issa');
  protected readonly submitting = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly vital = vital;
  protected readonly clock = clock;
  protected readonly parameterLabel = PARAMETER_LABEL;
  protected readonly unit = UNIT;
  protected readonly thresholdLabel = thresholdLabel;

  protected readonly since = computed(() =>
    duration(Math.floor((this.now() - Date.parse(this.alarm().raisedAt)) / 1000)),
  );
  /** The submit button stays disabled until a reason is picked: the brief makes it mandatory. */
  protected readonly canSubmit = computed(() => this.reason() !== null && !this.submitting());

  protected pick(value: string): void {
    this.reason.set(value);
  }

  protected onComment(event: Event): void {
    this.comment.set((event.target as HTMLTextAreaElement).value);
  }

  protected cancel(): void {
    this.closed.emit(null);
  }

  protected submit(): void {
    const reason = this.reason();
    if (!reason || this.submitting()) return;
    this.submitting.set(true);
    this.error.set(null);
    this.api
      .acknowledge(this.alarm().alertId, {
        reason,
        by: this.caregiver(),
        comment: this.comment().trim() || undefined,
      })
      .subscribe({
        next: (alarm) => this.closed.emit(alarm),
        error: (error: Error) => {
          this.error.set(error.message);
          this.submitting.set(false);
        },
      });
  }
}
