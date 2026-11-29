import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { APP_CONFIG, AppConfig } from './config';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  const config = app.get<AppConfig>(APP_CONFIG);
  app.setGlobalPrefix(config.prefix);
  // Behind a load balancer, TRUST_PROXY (hop count, e.g. "1") lets Express
  // honor X-Forwarded-For so rate limits and auth audit logs see the real
  // client IP. Off by default: trusting blindly lets clients spoof their IP.
  if (process.env.TRUST_PROXY) {
    const hops = Number.parseInt(process.env.TRUST_PROXY, 10);
    if (!Number.isNaN(hops) && hops > 0) {
      app.getHttpAdapter().getInstance().set('trust proxy', hops);
    }
  }
  // CORS: production must set CORS_ORIGINS (comma-separated). Dev reflects any
  // origin so local tooling works without config.
  const origins = (process.env.CORS_ORIGINS ?? '').split(',').map((o) => o.trim()).filter(Boolean);
  app.enableCors(
    origins.length
      ? { origin: origins, credentials: true }
      : { origin: true, credentials: true },
  );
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
