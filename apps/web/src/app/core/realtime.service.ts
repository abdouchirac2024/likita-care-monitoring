import { Injectable, signal, type Signal } from '@angular/core';
import { io, type Socket } from 'socket.io-client';

export type RealtimeEvent =
  | 'reading.created'
  | 'alarm.changed'
  | 'monitor.changed'
  | 'command.changed'
  | 'gap.detected';

/**
 * Server to client only. A lost event never matters: the store reloads a REST snapshot on
 * every (re)connection, so the displayed state can always be rebuilt.
 */
@Injectable({ providedIn: 'root' })
export class RealtimeService {
  private socket?: Socket;
  private readonly connectedSignal = signal(false);

  /** Always visible in the header: the user must never read stale values as live ones. */
  get connected(): Signal<boolean> {
    return this.connectedSignal.asReadonly();
  }

  connect(handlers: {
    onConnect: () => void;
    on: (event: RealtimeEvent, payload: unknown) => void;
  }): void {
    if (this.socket) return;
    this.socket = io({ path: '/socket.io', transports: ['websocket', 'polling'] });

    this.socket.on('connect', () => {
      this.connectedSignal.set(true);
      handlers.onConnect();
    });
    this.socket.on('disconnect', () => this.connectedSignal.set(false));
    this.socket.on('connect_error', () => this.connectedSignal.set(false));

    const events: RealtimeEvent[] = [
      'reading.created', 'alarm.changed', 'monitor.changed', 'command.changed', 'gap.detected',
    ];
    for (const event of events) this.socket.on(event, (payload: unknown) => handlers.on(event, payload));
  }

  disconnect(): void {
    this.socket?.disconnect();
    this.socket = undefined;
    this.connectedSignal.set(false);
  }
}
