import { Module } from '@nestjs/common';
import { RealtimeModule } from '../realtime/realtime.module.js';
import { CommandsController } from './commands.controller.js';
import { CommandsService } from './commands.service.js';
import { MqttPublisher } from './mqtt-publisher.js';

@Module({
  imports: [RealtimeModule],
  controllers: [CommandsController],
  providers: [CommandsService, MqttPublisher],
  exports: [CommandsService],
})
export class CommandsModule {}
