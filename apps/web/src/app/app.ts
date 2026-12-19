import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AlarmSoundService } from './core/alarm-sound.service.js';
import { MonitoringStore } from './core/monitoring.store.js';
import { clock } from './shared/format.js';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  protected readonly store = inject(MonitoringStore);
  protected readonly sound = inject(AlarmSoundService);

  protected readonly time = computed(() => clock(new Date(this.store.now()).toISOString()));
  protected readonly today = computed(() =>
    new Date(this.store.now()).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }),
  );
  protected readonly activeCount = computed(() => this.store.activeAlarms().length);

  constructor() {
    this.store.start();
  }

  protected async enableSound(): Promise<void> {
    await this.sound.enable();
  }

  protected mute(): void {
    this.sound.muteForTwoMinutes();
  }

  protected unmute(): void {
    this.sound.cancelMute();
  }
}
