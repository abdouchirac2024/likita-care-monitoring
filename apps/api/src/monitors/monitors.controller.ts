import { Controller, Get, NotFoundException, Param, Query } from '@nestjs/common';
import { HistoryQuery, MonitorIdParam, PERIODS } from './monitors.dto.js';
import { MonitorsRepository } from './monitors.repository.js';

@Controller('monitors')
export class MonitorsController {
  constructor(private readonly repository: MonitorsRepository) {}

  /** Snapshot the UI reloads on every (re)connection, so a lost WebSocket event never matters. */
  @Get()
  async list(): Promise<{ monitors: unknown[]; serverTime: string }> {
    return { monitors: await this.repository.listMonitors(), serverTime: new Date().toISOString() };
  }

  @Get(':monitorId/readings')
  async readings(
    @Param() { monitorId }: MonitorIdParam,
    @Query() query: HistoryQuery,
  ): Promise<unknown> {
    await this.ensureExists(monitorId);
    const to = new Date();
    const from = new Date(to.getTime() - PERIODS[query.period] * 1000);
    const { rows, nextCursor } = await this.repository.history(
      monitorId,
      from,
      to,
      query.limit,
      query.cursor ?? null,
    );
    return { monitorId, period: query.period, from: from.toISOString(), to: to.toISOString(), readings: rows, nextCursor };
  }

  @Get(':monitorId/stats')
  async stats(@Param() { monitorId }: MonitorIdParam, @Query() query: HistoryQuery): Promise<unknown> {
    await this.ensureExists(monitorId);
    const to = new Date();
    const from = new Date(to.getTime() - PERIODS[query.period] * 1000);
    return { monitorId, period: query.period, stats: await this.repository.stats(monitorId, from, to) };
  }

  @Get(':monitorId/events')
  async events(@Param() { monitorId }: MonitorIdParam, @Query() query: HistoryQuery): Promise<unknown> {
    await this.ensureExists(monitorId);
    return { monitorId, events: await this.repository.events(monitorId, Math.min(query.limit, 100)) };
  }

  private async ensureExists(monitorId: string): Promise<void> {
    if (!(await this.repository.exists(monitorId))) {
      throw new NotFoundException('Ce moniteur est introuvable.');
    }
  }
}
