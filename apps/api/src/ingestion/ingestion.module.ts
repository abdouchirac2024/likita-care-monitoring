import { Module } from '@nestjs/common';
import { RealtimeModule } from '../realtime/realtime.module.js';
import { IngestionRepository } from './ingestion.repository.js';
import { IngestionService } from './ingestion.service.js';
import { MqttConsumerProvider } from './mqtt.provider.js';

@Module({
  imports: [RealtimeModule],
  providers: [IngestionRepository, IngestionService, MqttConsumerProvider],
  exports: [IngestionService, MqttConsumerProvider, IngestionRepository],
})
export class IngestionModule {}
