import { Module } from '@nestjs/common';
import { RealtimeModule } from '../realtime/realtime.module.js';
import { MonitorsController } from './monitors.controller.js';
import { MonitorsRepository } from './monitors.repository.js';
import { SimulatorStateService } from './simulator-state.service.js';

@Module({
  imports: [RealtimeModule],
  controllers: [MonitorsController],
  providers: [MonitorsRepository, SimulatorStateService],
  exports: [MonitorsRepository, SimulatorStateService],
})
export class MonitorsModule {}
