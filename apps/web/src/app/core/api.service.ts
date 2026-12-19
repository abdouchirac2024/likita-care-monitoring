import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, throwError } from 'rxjs';
import type { Alarm, DeviceCommand, MonitorEvent, MonitorSummary, Parameter, PeriodKey, Reading, Stats } from './types.js';
import { GENERIC_ERROR } from './types.js';

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);
  private readonly base = '/api';

  monitors(): Observable<{ monitors: MonitorSummary[]; serverTime: string }> {
    return this.get('/monitors');
  }

  readings(monitorId: string, period: PeriodKey): Observable<{ readings: Reading[] }> {
    return this.get(`/monitors/${encodeURIComponent(monitorId)}/readings?period=${period}`);
  }

  stats(monitorId: string, period: PeriodKey): Observable<{ stats: Record<Parameter, Stats> }> {
    return this.get(`/monitors/${encodeURIComponent(monitorId)}/stats?period=${period}`);
  }

  events(monitorId: string): Observable<{ events: MonitorEvent[] }> {
    return this.get(`/monitors/${encodeURIComponent(monitorId)}/events?limit=40`);
  }

  alarms(status: string, monitorId?: string): Observable<{ alarms: Alarm[]; total: number }> {
    const query = new URLSearchParams({ status, limit: '100' });
    if (monitorId) query.set('monitorId', monitorId);
    return this.get(`/alarms?${query.toString()}`);
  }

  acknowledge(alertId: string, body: { reason: string; by: string; comment?: string }): Observable<Alarm> {
    return this.post(`/alarms/${encodeURIComponent(alertId)}/acknowledge`, body);
  }

  commands(monitorId?: string): Observable<DeviceCommand[]> {
    return this.get(monitorId ? `/commands?monitorId=${encodeURIComponent(monitorId)}` : '/commands');
  }

  sendCommand(body: { id: string; monitorId: string; payload: Record<string, unknown>; requestedBy?: string }): Observable<DeviceCommand> {
    return this.post('/commands', body);
  }

  private get<T>(path: string): Observable<T> {
    return this.http.get<T>(this.base + path).pipe(catchError(toUserError));
  }

  private post<T>(path: string, body: unknown): Observable<T> {
    return this.http.post<T>(this.base + path, body).pipe(catchError(toUserError));
  }
}

/** The user sees one generic sentence; the detail stays in the browser console and the API logs. */
function toUserError(error: HttpErrorResponse): Observable<never> {
  console.error('[api]', error.status, error.message);
  return throwError(() => new Error(GENERIC_ERROR));
}
