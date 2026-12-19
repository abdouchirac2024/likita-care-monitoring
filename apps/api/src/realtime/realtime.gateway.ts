import { Inject, Injectable } from '@nestjs/common';
import { WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import type { Server } from 'socket.io';
import { ENV, type Env } from '../config/env.js';

/**
 * Server to client only. Commands go through REST, for validation and status codes.
 * Every event carries the full new state of its object, so receiving one twice is harmless
 * and a lost event does not matter: the client reloads a REST snapshot on each reconnection.
 */
export type RealtimeEvent =
  | 'reading.created'
  | 'alarm.changed'
  | 'monitor.changed'
  | 'command.changed'
  | 'gap.detected';

@Injectable()
@WebSocketGateway({
  // The HTTP app's CORS does not cover the WebSocket: it is restricted here too.
  cors: { origin: process.env.CORS_ORIGIN ?? 'http://localhost:4200', credentials: false },
})
export class RealtimeGateway {
  @WebSocketServer() private server?: Server;

  constructor(@Inject(ENV) private readonly env: Env) {}

  emit(event: RealtimeEvent, payload: unknown): void {
    this.server?.emit(event, payload);
  }
}
