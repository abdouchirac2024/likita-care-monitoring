import { Module } from '@nestjs/common';
import { RealtimeModule } from '../realtime/realtime.module.js';
import { AlarmsController } from './alarms.controller.js';
import { AlarmsRepository } from './alarms.repository.js';

@Module({
  imports: [RealtimeModule],
  controllers: [AlarmsController],
  providers: [AlarmsRepository],
  exports: [AlarmsRepository],
})
export class AlarmsModule {}
