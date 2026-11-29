import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { APP_CONFIG, AppConfig } from './config';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  const config = app.get<AppConfig>(APP_CONFIG);
  app.setGlobalPrefix(config.prefix);
  app.enableCors({ origin: true, credentials: true }); // tightened in Phase 6 hardening
  // Dev only: serve locally-stored uploads. Production uses Cloudinary URLs.
  if (!process.env.CLOUDINARY_CLOUD_NAME) {
    const express = await import('express');
    app.use('/uploads', express.static(process.env.UPLOAD_DIR ?? './uploads', {
      fallthrough: true,
      maxAge: '7d',
      dotfiles: 'deny',
    }));
  }
  await app.listen(config.port);
  process.stdout.write(`API listening on :${config.port}/${config.prefix}\n`);
}

void bootstrap();
