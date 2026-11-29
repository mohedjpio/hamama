import { Controller, Get } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CacheService } from '../cache/cache.service';
import { Public } from '../common/decorators';

@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
  ) {}

  @Public()
  @Get()
  async check() {
    let db = 'up';
    try {
      await this.prisma.client.$queryRaw`SELECT 1`;
    } catch {
      db = 'down';
    }
    return { status: db === 'up' ? 'ok' : 'degraded', db };
  }

  /** Readiness for load balancers: DB + cache backend round-trips. */
  @Public()
  @Get('ready')
  async ready() {
    let db = 'up';
    let cacheBackend = 'up';
    try {
      await this.prisma.client.$queryRaw`SELECT 1`;
    } catch {
      db = 'down';
    }
    try {
      const probe = `ready:${Date.now()}`;
      await this.cache.set(probe, '1', 5);
      await this.cache.get(probe);
    } catch {
      cacheBackend = 'down';
    }
    const ok = db === 'up' && cacheBackend === 'up';
    return { status: ok ? 'ready' : 'not_ready', db, cache: cacheBackend, backend: this.cache.backend };
  }
}
