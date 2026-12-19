import { Body, Controller, Get, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';
import { AcknowledgeBody, AlarmListQuery, AlertIdParam } from './alarms.dto.js';
import { AlarmsRepository } from './alarms.repository.js';

@Controller('alarms')
export class AlarmsController {
  constructor(
    private readonly repository: AlarmsRepository,
    private readonly realtime: RealtimeGateway,
  ) {}

  @Get()
  list(@Query() query: AlarmListQuery): Promise<unknown> {
    return this.repository.list(query);
  }

  /** Acknowledging silences the sound. It does not resolve the alarm. */
  @Post(':alertId/acknowledge')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async acknowledge(
    @Param() { alertId }: AlertIdParam,
    @Body() body: AcknowledgeBody,
  ): Promise<unknown> {
    const alarm = await this.repository.acknowledge(alertId, body);
    if (!alarm) throw new NotFoundException('Cette alarme est introuvable.');
    this.realtime.emit('alarm.changed', alarm);
    return alarm;
  }
}
