import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import helmet from 'helmet';
import { AppModule } from './app.module.js';
import { AllExceptionsFilter } from './common/all-exceptions.filter.js';
import { loadEnv } from './config/env.js';

async function bootstrap(): Promise<void> {
  // Refuse to start on an invalid configuration rather than failing halfway through.
  const env = loadEnv();

  const app = await NestFactory.create(AppModule, { bodyParser: true, rawBody: false });
  app.setGlobalPrefix('api');
  app.use(helmet());
  // No '*': only the web app may call the API. The WebSocket sets its own origin.
  app.enableCors({ origin: env.CORS_ORIGIN, credentials: false });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true, // an unexpected field is a bug or an attack, not something to ignore
      transform: true,
      transformOptions: { enableImplicitConversion: false },
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());
  app.enableShutdownHooks();

  await app.listen(env.API_PORT);
  Logger.log(`API listening on port ${env.API_PORT}`, 'Bootstrap');
}
await bootstrap();
