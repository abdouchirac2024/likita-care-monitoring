import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';
import { MONITOR_ID } from '../monitors/monitors.dto.js';

/** Closed list, exactly the options of the acknowledgement modal. */
export const ACK_REASONS = [
  'patient-examined',
  'probe-repositioned',
  'false-alarm',
  'other',
] as const;
export type AckReason = (typeof ACK_REASONS)[number];

export class AlarmListQuery {
  @IsOptional() @IsIn(['all', 'active', 'critical', 'technical'])
  status: 'all' | 'active' | 'critical' | 'technical' = 'all';

  @IsOptional() @Matches(MONITOR_ID)
  monitorId?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200)
  limit = 50;

  @IsOptional() @Type(() => Number) @IsInt() @Min(0)
  offset = 0;
}

export class AlertIdParam {
  @IsUUID() alertId!: string;
}

export class AcknowledgeBody {
  /** Mandatory: the brief and mockup 2b both require a reason. */
  @IsIn(ACK_REASONS) reason!: AckReason;

  @IsString() @MaxLength(80) by!: string;

  @IsOptional() @IsString() @MaxLength(500) comment?: string;
}
