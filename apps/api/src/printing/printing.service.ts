import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash, randomBytes, randomInt } from 'crypto';
import { AdminPrismaService } from '../prisma/admin-prisma.service';
import { PrismaService } from '../prisma/prisma.service';
import { errors } from '../common/errors';
import { RateLimitService } from '../common/rate-limit/rate-limit.service';
import { PrintEvents } from './print-events';
import { composeReceipt, composeTestPage } from './receipt';

export const ONLINE_WINDOW_MS = 60_000;
export const CLAIM_TIMEOUT_MS = 60_000;
export const MAX_ATTEMPTS = 6;
const PAIRING_TTL_MS = 10 * 60_000;
/** Pairing attempts are throttled on the shared store, over this window. */
const PAIR_WINDOW_MS = 10 * 60_000;
const PAIR_IP_LIMIT = 10; // per IP: a till behind one address pairs in a minute
const PAIR_CODE_LIMIT = 10; // per attempted code
const PAIR_RESTAURANT_LIMIT = 20; // per restaurant, once a code identifies one
/** 8 chars from 32 is 2^40, and no 0/O/1/I: the code gets read off a screen. */
const PAIR_CODE_LENGTH = 8;
const PAIR_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
/** 30s, 1m, 2m, 4m, 8m, 10m: a real print error backs off; an offline printer is not an error. */
export const backoffMs = (attempts: number) => Math.min(30_000 * 2 ** Math.max(0, attempts - 1), 10 * 60_000);

export interface AgentDevice { id: string; restaurantId: string }

@Injectable()
export class PrintingService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrintingService.name);
  private sweep?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly admin: AdminPrismaService,
    private readonly events: PrintEvents,
    private readonly rateLimit: RateLimitService,
  ) {}

  onModuleInit() {
    // Re-announce due jobs (backoff elapsed, stale claims) to open streams. Cross-tenant by nature.
    this.sweep = setInterval(() => { void this.sweepDue().catch((e) => this.logger.warn(`print sweep failed: ${(e as Error).message}`)); }, 10_000);
    this.sweep.unref();
  }
  onModuleDestroy() { if (this.sweep) clearInterval(this.sweep); }

  private dueWhere(now = new Date()): Prisma.PrintJobWhereInput {
    return {
      OR: [
        { status: 'PENDING', nextAttemptAt: { lte: now } },
        { status: 'CLAIMED', claimedAt: { lt: new Date(now.getTime() - CLAIM_TIMEOUT_MS) } },
      ],
    };
  }

  async sweepDue() {
    const due = await this.admin.client.printJob.findMany({
      where: { ...this.dueWhere(), deviceId: { not: null } }, select: { id: true, deviceId: true }, take: 200,
    });
    for (const j of due) if (j.deviceId) this.events.jobReady(j.deviceId, j.id);
  }

  // ---- job creation (inside the order's tenant transaction) ----

  /** One ORDER_CHECK job per order when the restaurant's auto-print is on. Idempotent on (restaurant, order, kind). */
  async enqueueOrderCheck(restaurantId: string, orderId: string) {
    const c = this.prisma.client;
    const setting = await c.restaurantSetting.findUnique({ where: { restaurantId }, select: { autoPrint: true } });
    if (setting && !setting.autoPrint) return;
    const order = await c.order.findUnique({
      where: { id: orderId },
      include: { items: true, restaurant: { select: { name: true, timezoneOffsetMinutes: true, settings: { select: { logoUrl: true } } } } },
    });
    if (!order) return;
    const payload = composeReceipt({
      restaurantName: order.restaurant.name, logoUrl: order.restaurant.settings?.logoUrl ?? null,
      timezoneOffsetMinutes: order.restaurant.timezoneOffsetMinutes, orderNumber: order.orderNumber,
      type: order.type, customerName: order.customerName, tableLabel: order.tableLabel, courierName: order.courierName, createdAt: order.createdAt,
      subtotal: order.subtotal, deliveryFee: order.deliveryFee, discountAmount: order.discountAmount, total: order.total, currency: order.currency,
      paymentMethod: order.paymentMethod, paymentStatus: order.paymentStatus, collectedMethod: order.collectedMethod,
      items: order.items,
    });
    // One job for the restaurant, not per device: whichever page is open on a till prints it.
    await c.printJob.createMany({
      data: [{ restaurantId, orderId, kind: 'ORDER_CHECK', payload: payload as unknown as Prisma.InputJsonValue }],
      skipDuplicates: true,
    });
    const jobs = await c.printJob.findMany({ where: { orderId, kind: 'ORDER_CHECK', status: 'PENDING' }, select: { id: true, deviceId: true } });
    this.prisma.afterCommit(() => { for (const j of jobs) if (j.deviceId) this.events.jobReady(j.deviceId, j.id); });
  }

  // ---- dashboard side (tenant context from the route) ----

  async createPairing(restaurantId: string, userId: string) {
    for (let i = 0; i < 8; i++) {
      const code = Array.from({ length: PAIR_CODE_LENGTH }, () => PAIR_ALPHABET[randomInt(0, PAIR_ALPHABET.length)]).join('');
      const codeHash = sha(code);
      const clash = await this.admin.client.printPairing.findUnique({ where: { codeHash } });
      if (clash && !clash.usedAt && clash.expiresAt > new Date()) continue;
      if (clash) await this.admin.client.printPairing.delete({ where: { codeHash } });
      const expiresAt = new Date(Date.now() + PAIRING_TTL_MS);
      await this.prisma.client.printPairing.create({ data: { restaurantId, codeHash, expiresAt, createdByUserId: userId } });
      return { code, expiresAt };
    }
    throw errors.tooMany();
  }

  async listDevices(restaurantId: string) {
    const now = Date.now();
    const devices = await this.prisma.client.printDevice.findMany({
      where: { restaurantId, revokedAt: null }, orderBy: { createdAt: 'asc' },
    });
    const counts = await this.prisma.client.printJob.groupBy({
      by: ['deviceId', 'status'], where: { restaurantId, status: { in: ['PENDING', 'CLAIMED', 'FAILED'] } }, _count: { _all: true },
    });
    const out = devices.map((d) => {
      const n = (st: string[]) => counts.filter((x) => x.deviceId === d.id && st.includes(x.status)).reduce((a, x) => a + x._count._all, 0);
      return {
        id: d.id, name: d.name, createdAt: d.createdAt, lastSeenAt: d.lastSeenAt,
        online: !!d.lastSeenAt && now - d.lastSeenAt.getTime() < ONLINE_WINDOW_MS,
        printerOk: d.printerOk, printerError: d.printerError, printerCheckedAt: d.printerCheckedAt,
        waiting: n(['PENDING', 'CLAIMED']), failed: n(['FAILED']),
      };
    });
    const setting = await this.prisma.client.restaurantSetting.findUnique({ where: { restaurantId }, select: { autoPrint: true } });
    return { autoPrint: setting?.autoPrint ?? true, devices: out };
  }

  async removeDevice(restaurantId: string, deviceId: string) {
    const d = await this.prisma.client.printDevice.findFirst({ where: { id: deviceId, restaurantId, revokedAt: null } });
    if (!d) throw errors.printDeviceNotFound();
    await this.prisma.client.printDevice.update({ where: { id: d.id }, data: { revokedAt: new Date() } });
    // Anything it never printed is not lost: the order card still prints it, and it no longer waits on a dead device.
    await this.prisma.client.printJob.deleteMany({ where: { deviceId: d.id, status: { in: ['PENDING', 'CLAIMED', 'FAILED'] } } });
    return { removed: true };
  }

  /** Jobs that need a human: failed prints waiting for a retry, newest first. */
  async listFailedJobs(restaurantId: string) {
    const rows = await this.prisma.client.printJob.findMany({
      where: { restaurantId, status: 'FAILED' }, orderBy: { createdAt: 'desc' }, take: 20,
      select: { id: true, deviceId: true, orderId: true, kind: true, attempts: true, lastError: true, createdAt: true, order: { select: { orderNumber: true } } },
    });
    return rows.map((r) => ({ ...r, orderNumber: r.order?.orderNumber ?? null, order: undefined }));
  }

  async testPage(restaurantId: string, deviceId: string) {
    const d = await this.prisma.client.printDevice.findFirst({ where: { id: deviceId, restaurantId, revokedAt: null } });
    if (!d) throw errors.printDeviceNotFound();
    const r = await this.prisma.client.restaurant.findUnique({ where: { id: restaurantId }, select: { name: true } });
    const job = await this.prisma.client.printJob.create({
      data: { restaurantId, deviceId: d.id, kind: 'TEST', payload: composeTestPage(r?.name ?? '', d.name) as unknown as Prisma.InputJsonValue },
    });
    this.prisma.afterCommit(() => this.events.jobReady(d.id, job.id));
    return { jobId: job.id };
  }

  async retryJob(restaurantId: string, jobId: string) {
    const res = await this.prisma.client.printJob.updateMany({
      where: { id: jobId, restaurantId, status: 'FAILED' },
      data: { status: 'PENDING', attempts: 0, lastError: null, nextAttemptAt: new Date() },
    });
    if (res.count === 0) throw errors.printJobNotFound();
    const job = await this.prisma.client.printJob.findUnique({ where: { id: jobId }, select: { deviceId: true } });
    this.prisma.afterCommit(() => { if (job?.deviceId) this.events.jobReady(job.deviceId, jobId); });
    return { retried: true };
  }

  // ---- browser side: any open dashboard page claims and prints (restaurant-scoped lease) ----

  /** Queue summary for the printers page and the board chip. */
  async queueState(restaurantId: string) {
    const now = new Date();
    const [waiting, failed, printedToday, setting] = await Promise.all([
      this.prisma.client.printJob.count({ where: { restaurantId, OR: [{ status: 'PENDING' }, { status: 'CLAIMED' }] } }),
      this.prisma.client.printJob.count({ where: { restaurantId, status: 'FAILED' } }),
      this.prisma.client.printJob.count({ where: { restaurantId, status: 'PRINTED', printedAt: { gte: new Date(now.getTime() - 24 * 3600_000) } } }),
      this.prisma.client.restaurantSetting.findUnique({ where: { restaurantId }, select: { autoPrint: true } }),
    ]);
    return { autoPrint: setting?.autoPrint ?? true, waiting, failed, printedToday };
  }

  /**
   * Lease one due job to this page. Atomic in the database: two open pages never
   * get the same job, and a lease nobody finished comes back after 60s.
   */
  async claimForBrowser(restaurantId: string, tabId: string) {
    const rows = await this.prisma.client.$queryRaw<{ id: string; kind: string; orderId: string | null; payload: Prisma.JsonValue; attempts: number }[]>`
      UPDATE "PrintJob" SET "status" = 'CLAIMED', "claimedAt" = now(), "claimedBy" = ${tabId}
      WHERE "id" = (
        SELECT "id" FROM "PrintJob"
        WHERE "restaurantId" = ${restaurantId}::uuid
          AND (("status" = 'PENDING' AND "nextAttemptAt" <= now())
            OR ("status" = 'CLAIMED' AND "claimedAt" < now() - interval '60 seconds'))
        ORDER BY "createdAt" ASC
        LIMIT 1
        FOR UPDATE SKIP LOCKED
      )
      RETURNING "id", "kind", "orderId", "payload", "attempts"
    `;
    return rows[0] ?? null;
  }

  /** Same rules as the agent: ok is final; offline waits 30s without using an attempt; errors back off and cap. */
  async ackForBrowser(restaurantId: string, jobId: string, body: { ok: boolean; offline?: boolean; error?: string }) {
    const job = await this.prisma.client.printJob.findFirst({ where: { id: jobId, restaurantId } });
    if (!job) throw errors.printJobNotFound();
    if (job.status === 'PRINTED') return { status: 'PRINTED' as const };
    const now = new Date();
    if (body.ok) {
      await this.prisma.client.printJob.update({ where: { id: job.id }, data: { status: 'PRINTED', printedAt: now, claimedBy: null, lastError: null } });
      return { status: 'PRINTED' as const };
    }
    const err = (body.error ?? 'print failed').slice(0, 300);
    if (body.offline) {
      await this.prisma.client.printJob.update({ where: { id: job.id }, data: { status: 'PENDING', claimedAt: null, claimedBy: null, lastError: err, nextAttemptAt: new Date(now.getTime() + 30_000) } });
      return { status: 'PENDING' as const };
    }
    const attempts = job.attempts + 1;
    if (attempts >= MAX_ATTEMPTS) {
      await this.prisma.client.printJob.update({ where: { id: job.id }, data: { status: 'FAILED', attempts, claimedAt: null, claimedBy: null, lastError: err } });
      return { status: 'FAILED' as const };
    }
    await this.prisma.client.printJob.update({ where: { id: job.id }, data: { status: 'PENDING', attempts, claimedAt: null, claimedBy: null, lastError: err, nextAttemptAt: new Date(now.getTime() + backoffMs(attempts)) } });
    return { status: 'PENDING' as const };
  }

  // ---- agent side (device token; each call opens its own tenant context) ----

  async authenticate(token: string | undefined): Promise<AgentDevice> {
    if (!token) throw errors.printAgentUnauthorized();
    const d = await this.admin.client.printDevice.findUnique({ where: { tokenHash: sha(token) } });
    if (!d || d.revokedAt) throw errors.printAgentUnauthorized();
    return { id: d.id, restaurantId: d.restaurantId };
  }

  /** The agent says what it last saw of the printer, so the board can show "printer offline" instead of silence. */
  async reportPrinter(dev: AgentDevice, ok: boolean, error?: string) {
    await this.admin.client.printDevice.update({
      where: { id: dev.id },
      data: { printerOk: ok, printerCheckedAt: new Date(), printerError: ok ? null : (error ?? 'printer unreachable').slice(0, 200), lastSeenAt: new Date() },
    });
    return { ok };
  }

  async touch(deviceId: string) {
    await this.admin.client.printDevice.update({ where: { id: deviceId }, data: { lastSeenAt: new Date() } }).catch(() => undefined);
  }

  /**
   * A pairing code is a bearer credential for a till: whoever sends it first
   * gets a device token for the restaurant and can read and claim its print
   * jobs. The throttle therefore lives on RateLimitService, the same store the
   * login limit uses - Redis when REDIS_URL is set, so the counter survives a
   * restart and holds across instances, with the documented in-memory fallback
   * when it is not. Keys: per IP, per attempted code, and per restaurant once a
   * code identifies one. Every attempt counts, not only the failures, so the
   * limits leave room for a venue pairing several tills from one address.
   */
  async pair(rawCode: string, name: string, ip: string) {
    const code = rawCode.trim().toUpperCase();
    if (!(await this.rateLimit.allow(`print-pair:ip:${ip}`, PAIR_IP_LIMIT, PAIR_WINDOW_MS))) throw errors.tooMany();
    if (!(await this.rateLimit.allow(`print-pair:code:${sha(code)}`, PAIR_CODE_LIMIT, PAIR_WINDOW_MS))) throw errors.tooMany();
    const p = await this.admin.client.printPairing.findUnique({ where: { codeHash: sha(code) } });
    if (!p || p.usedAt || p.expiresAt <= new Date()) throw errors.printPairingInvalid();
    if (!(await this.rateLimit.allow(`print-pair:restaurant:${p.restaurantId}`, PAIR_RESTAURANT_LIMIT, PAIR_WINDOW_MS))) {
      throw errors.tooMany();
    }
    // Single use: the update only wins once, so two agents with one code cannot both pair.
    const used = await this.admin.client.printPairing.updateMany({ where: { id: p.id, usedAt: null }, data: { usedAt: new Date() } });
    if (used.count === 0) throw errors.printPairingInvalid();
    const token = `pa_${randomBytes(32).toString('hex')}`;
    const device = await this.admin.client.printDevice.create({
      data: { restaurantId: p.restaurantId, name: name.trim().slice(0, 60) || 'Till', tokenHash: sha(token), lastSeenAt: new Date() },
    });
    return { deviceToken: token, deviceId: device.id, restaurantId: p.restaurantId };
  }

  /** Ids of jobs the device may claim now. */
  async dueJobIds(dev: AgentDevice): Promise<string[]> {
    const rows = await this.prisma.withTenant(dev.restaurantId, () =>
      this.prisma.client.printJob.findMany({
        where: { deviceId: dev.id, ...this.dueWhere() }, orderBy: { createdAt: 'asc' }, select: { id: true }, take: 100,
      }));
    return rows.map((r) => r.id);
  }

  /** Atomic: exactly one claimer wins a due job. A claim nobody ACKed for 60s can be taken again. */
  async claim(dev: AgentDevice, jobId: string) {
    return this.prisma.withTenant(dev.restaurantId, async () => {
      const now = new Date();
      const won = await this.prisma.client.printJob.updateMany({
        where: { id: jobId, deviceId: dev.id, ...this.dueWhere(now) },
        data: { status: 'CLAIMED', claimedAt: now },
      });
      if (won.count === 0) {
        const j = await this.prisma.client.printJob.findFirst({ where: { id: jobId, deviceId: dev.id }, select: { status: true } });
        if (!j) throw errors.printJobNotFound();
        throw errors.printJobNotAvailable();
      }
      const job = await this.prisma.client.printJob.findUniqueOrThrow({ where: { id: jobId } });
      return { id: job.id, kind: job.kind, orderId: job.orderId, attempts: job.attempts, payload: job.payload };
    });
  }

  /**
   * ok: printed, terminal. offline: the printer could not be reached; back to the queue
   * without using an attempt. Anything else is a print error: back off, and after the cap
   * the job stays FAILED until someone retries it from the dashboard.
   */
  async ack(dev: AgentDevice, jobId: string, body: { ok: boolean; offline?: boolean; error?: string }) {
    return this.prisma.withTenant(dev.restaurantId, async () => {
      const job = await this.prisma.client.printJob.findFirst({ where: { id: jobId, deviceId: dev.id } });
      if (!job) throw errors.printJobNotFound();
      if (job.status === 'PRINTED') return { status: 'PRINTED' as const }; // a repeated ACK changes nothing
      const now = new Date();
      if (body.ok) {
        await this.prisma.client.printJob.update({ where: { id: job.id }, data: { status: 'PRINTED', printedAt: now, lastError: null } });
        return { status: 'PRINTED' as const };
      }
      const err = (body.error ?? 'print failed').slice(0, 300);
      if (body.offline) {
        await this.prisma.client.printJob.update({
          where: { id: job.id }, data: { status: 'PENDING', claimedAt: null, lastError: err, nextAttemptAt: new Date(now.getTime() + 30_000) },
        });
        return { status: 'PENDING' as const };
      }
      const attempts = job.attempts + 1;
      if (attempts >= MAX_ATTEMPTS) {
        await this.prisma.client.printJob.update({ where: { id: job.id }, data: { status: 'FAILED', attempts, claimedAt: null, lastError: err } });
        return { status: 'FAILED' as const };
      }
      await this.prisma.client.printJob.update({
        where: { id: job.id },
        data: { status: 'PENDING', attempts, claimedAt: null, lastError: err, nextAttemptAt: new Date(now.getTime() + backoffMs(attempts)) },
      });
      return { status: 'PENDING' as const };
    });
  }
}
