import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { APP_CONFIG, AppConfig, validateEnv } from './config';
import { statSync } from 'node:fs';
import path from 'node:path';

async function bootstrap(): Promise<void> {
  refuseOnBadEnv();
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
  // Production with local storage: the uploads must sit on a mounted volume, or
  // every image is lost the next time the container is recreated.
  if (config.nodeEnv === 'production' && !process.env.CLOUDINARY_CLOUD_NAME) {
    assertUploadsOnVolume(process.env.UPLOAD_DIR ?? '');
  }
  // Serve locally-stored uploads whenever the local driver is the one wired (no
  // Cloudinary), which includes production on a mounted volume - see
  // assertUploadsOnVolume above. With Cloudinary configured there is no mount,
  // and the public menu points at Cloudinary URLs instead.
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

void bootstrap().catch((e: unknown) => {
  // A refused boot must say why, once, without a stack trace nobody reads.
  process.stderr.write(`API refused to start: ${(e as Error).message}\n`);
  process.exit(1);
});

/**
 * Environment validation runs before Nest is created, so a bad config prints one
 * readable line and the list of problems, not a framework stack trace above them.
 */
function refuseOnBadEnv(): void {
  const problems = validateEnv();
  if (problems.length === 0) return;
  process.stderr.write(`API refused to start: invalid environment configuration (${problems.length} problem(s))\n`);
  for (const problem of problems) process.stderr.write(`  - ${problem}\n`);
  process.exit(1);
}

/** UPLOAD_DIR must be an absolute path on a filesystem that is not the container's own. */
function assertUploadsOnVolume(dir: string): void {
  if (!dir || !path.isAbsolute(dir)) {
    throw new Error('UPLOAD_DIR must be an absolute path in production when Cloudinary is not configured (mount a volume there, e.g. /data/uploads)');
  }
  let device: number;
  try {
    device = statSync(dir).dev;
  } catch {
    throw new Error(`UPLOAD_DIR ${dir} does not exist; mount the uploads volume there before starting`);
  }
  if (device === statSync(process.cwd()).dev && process.env.UPLOAD_DIR_ALLOW_SAME_FS !== '1') {
    throw new Error(`UPLOAD_DIR ${dir} is on the container filesystem, not a mounted volume, so uploads are lost on redeploy. Mount a volume at that path, configure CLOUDINARY_*, or set UPLOAD_DIR_ALLOW_SAME_FS=1 if it really is a bind mount on the same device`);
  }
}
