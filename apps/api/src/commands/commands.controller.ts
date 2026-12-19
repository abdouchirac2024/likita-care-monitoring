import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CommandListQuery, CreateCommandBody } from './commands.dto.js';
import { CommandsService } from './commands.service.js';

@Controller('commands')
export class CommandsController {
  constructor(private readonly service: CommandsService) {}

  @Get()
  list(@Query() query: CommandListQuery): Promise<unknown[]> {
    return this.service.list(query.monitorId, query.limit);
  }

  /** Tighter limit than reads: this one acts on a patient's monitor. */
  @Post()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  create(@Body() body: CreateCommandBody): Promise<unknown> {
    return this.service.create(body);
  }
}
