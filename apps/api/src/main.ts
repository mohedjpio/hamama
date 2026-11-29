import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { APP_CONFIG, AppConfig } from './config';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  const config = app.get<AppConfig>(APP_CONFIG);
  app.setGlobalPrefix(config.prefix);
  app.enableCors({ origin: true, credentials: true }); // tightened in Phase 6 hardening
  await app.listen(config.port);
  process.stdout.write(`API listening on :${config.port}/${config.prefix}\n`);
}

void bootstrap();
