import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from './app';
import { AlarmSoundService } from './core/alarm-sound.service';
import { MonitoringStore } from './core/monitoring.store';

/**
 * The shell is tested with stubbed services: what matters here is that a caregiver can always
 * see whether data is live and whether the alarm sound would actually be heard.
 */
const connected = signal(true);
const blocked = signal(true);
const muted = signal(false);
const required = signal<'critical' | null>(null);

const storeStub = {
  connected,
  now: signal(Date.parse('2026-12-19T10:00:00Z')),
  activeAlarms: signal([]),
  alarms: signal([]),
  start: () => undefined,
};

const soundStub = {
  blocked,
  muted,
  required,
  mutedSecondsLeft: signal(0),
  enable: async () => undefined,
  muteForTwoMinutes: () => undefined,
  cancelMute: () => undefined,
};

const render = async (): Promise<HTMLElement> => {
  const fixture = TestBed.createComponent(App);
  await fixture.whenStable();
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
};

describe('App shell', () => {
  beforeEach(async () => {
    connected.set(true);
    blocked.set(true);
    muted.set(false);
    required.set(null);
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: MonitoringStore, useValue: storeStub },
        { provide: AlarmSoundService, useValue: soundStub },
      ],
    }).compileComponents();
  });

  it('shows the application title and the three screens', async () => {
    const dom = await render();
    expect(dom.querySelector('h1')?.textContent).toContain('Plateforme de surveillance');
    const tabs = [...dom.querySelectorAll('nav.tabs a')].map((a) => a.textContent?.trim());
    expect(tabs).toHaveLength(3);
  });

  it('shows a permanent banner while the connection is lost', async () => {
    connected.set(false);
    const dom = await render();
    const banner = dom.querySelector('.banner');
    expect(banner?.textContent).toContain('Connexion perdue');
    // role="alert" so a screen reader announces it, not only sighted users.
    expect(banner?.getAttribute('role')).toBe('alert');
  });

  it('offers to enable the sound while the browser blocks audio', async () => {
    // An alarm nobody can hear is an alarm missed: the state must never be implicit.
    const dom = await render();
    expect(dom.querySelector('.sound')?.textContent).toContain('Activer le son');
  });

  it('offers to silence the sound only while an alarm is actually ringing', async () => {
    blocked.set(false);
    const silent = await render();
    expect(silent.querySelector<HTMLButtonElement>('.sound')?.disabled).toBe(true);

    required.set('critical');
    const ringing = await render();
    const button = ringing.querySelector<HTMLButtonElement>('.sound');
    expect(button?.disabled).toBe(false);
    expect(button?.textContent).toContain('Couper le son 2 min');
  });
});
