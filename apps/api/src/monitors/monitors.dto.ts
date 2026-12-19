import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsISO8601, Matches, Max, Min } from 'class-validator';

/** Same shape the database enforces: safe to use as a single MQTT topic segment. */
export const MONITOR_ID = /^[A-Za-z0-9_-]{1,64}$/;

export class MonitorIdParam {
  @Matches(MONITOR_ID, { message: 'monitorId has an invalid format' })
  monitorId!: string;
}

export const PERIODS = { '1min': 60, '15min': 900, '1h': 3600 } as const;
export type PeriodKey = keyof typeof PERIODS;

export class HistoryQuery {
  @IsOptional() @IsIn(Object.keys(PERIODS))
  period: PeriodKey = '15min';

  /** Hard cap: a wide range must never be able to pull the whole table. */
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(2000)
  limit = 900;

  @IsOptional() @IsISO8601()
  cursor?: string;
}
