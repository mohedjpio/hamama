import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { PrismaService } from '../../src/prisma/prisma.service';
import { MailerService } from '../../src/auth/mailer.service';
import { CacheService } from '../../src/cache/cache.service';
import { RateLimitService } from '../../src/common/rate-limit/rate-limit.service';

export interface CapturedMail {
  verificationTokens: Map<string, string>;
  resetTokens: Map<string, string>;
  /** email -> latest staff invite token */
  inviteTokens: Map<string, string>;
}

export interface TestApp {
  app: INestApplication;
  http: ReturnType<typeof request>;
  prisma: PrismaService;
  mail: CapturedMail;
  cache: CacheService;
  rateLimit: RateLimitService;
}

export async function createTestApp(): Promise<TestApp> {
  const mail: CapturedMail = { verificationTokens: new Map(), resetTokens: new Map(), inviteTokens: new Map() };
  const mailerStub = {
    sendVerificationEmail: (to: string, token: string) => { mail.verificationTokens.set(to, token); },
    sendStaffInviteEmail: (to: string, token: string) => { mail.inviteTokens.set(to, token); },
    sendPasswordResetEmail: (to: string, token: string) => { mail.resetTokens.set(to, token); },
  };

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(MailerService)
    .useValue(mailerStub)
    .compile();

  const app = moduleRef.createNestApplication();
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  await app.init();
  const prisma = app.get(PrismaService);
  return {
    app,
    http: request(app.getHttpServer()),
    prisma,
    mail,
    cache: app.get(CacheService),
    rateLimit: app.get(RateLimitService),
  };
}

/** DB truncate + plan reseed + cache flush + rate-limit reset. */
export async function cleanAll(t: TestApp): Promise<void> {
  await cleanDatabase(t.prisma);
  await t.cache.reset();
  await t.rateLimit.resetAll();
}

export async function seedTestPlans(prisma: PrismaService): Promise<void> {
  // Test-only plan limits (values are config, not logic; production seed
  // keeps the commercial values). The limits suite overrides these per test.
  await prisma.plan.upsert({
    where: { code: 'starter' },
    update: {},
    create: {
      code: 'starter', name: 'Starter',
      monthlyPrice: 199, annualPrice: 1990, currency: 'EGP',
      maxProducts: 50, maxMenus: 10, maxTeamMembers: 0, staffAccounts: false, maxStorageMb: 200,
      analyticsEnabled: false, advancedCustomization: false,
    },
  });
  await prisma.plan.upsert({
    where: { code: 'pro' },
    update: {},
    create: {
      code: 'pro', name: 'Pro',
      monthlyPrice: 499, annualPrice: 4990, currency: 'EGP',
      maxProducts: null, maxMenus: null, maxTeamMembers: 3, staffAccounts: true, maxCouriers: 2, maxStorageMb: 2048,
      analyticsEnabled: true, advancedCustomization: true,
    },
  });
}

export async function cleanDatabase(prisma: PrismaService): Promise<void> {
  // Truncate everything, restart identities, cascade. Order-independent.
  await prisma.$executeRawUnsafe(`
    DO $$ DECLARE r RECORD;
    BEGIN
      FOR r IN (SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations')
      LOOP
        EXECUTE 'TRUNCATE TABLE public.' || quote_ident(r.tablename) || ' CASCADE';
      END LOOP;
    END $$;
  `);
  await seedTestPlans(prisma);
}

export async function registerAndLogin(
  http: ReturnType<typeof request>,
  email: string,
  name = 'Test User',
): Promise<{ accessToken: string; refreshToken: string; userId: string }> {
  await http.post('/api/v1/auth/register').send({ email, password: 'password123', name }).expect(201);
  const res = await http
    .post('/api/v1/auth/login')
    .send({ email, password: 'password123' })
    .expect(200);
  return {
    accessToken: res.body.accessToken,
    refreshToken: res.body.refreshToken,
    userId: res.body.user.id,
  };
}

export async function createRestaurant(
  http: ReturnType<typeof request>,
  accessToken: string,
  name = 'Pizza Palace',
): Promise<{ id: string; slug: string }> {
  const res = await http
    .post('/api/v1/restaurants')
    .set('Authorization', `Bearer ${accessToken}`)
    .send({ name });
  expect(res.status).toBe(201);
  return res.body;
}

/** Grants a user platform-admin access with a superadmin role (all permissions). */
export async function makePlatformAdmin(prisma: PrismaService, userId: string): Promise<void> {
  const role = await prisma.platformRole.upsert({
    where: { name: 'superadmin' },
    update: {},
    create: {
      name: 'superadmin',
      permissions: {
        create: [
          { action: 'restaurants.read' },
          { action: 'restaurants.suspend' },
          { action: 'users.read' },
          { action: 'audit.read' },
          { action: 'coupons.manage' },
          { action: 'admins.manage' },
          { action: 'plans.manage' },
        ],
      },
    },
  });
  await prisma.platformAdmin.upsert({
    where: { userId },
    update: { roleId: role.id },
    create: { userId, roleId: role.id },
  });
}

/** Grants a platform-admin role with only the listed permissions. */
export async function makeRestrictedAdmin(prisma: PrismaService, userId: string, actions: string[]): Promise<void> {
  const role = await prisma.platformRole.create({
    data: { name: `restricted-${userId.slice(0, 8)}`, permissions: { create: actions.map((action) => ({ action })) } },
  });
  await prisma.platformAdmin.create({ data: { userId, roleId: role.id } });
}

/** Moves the restaurant's subscription to the Pro plan (staff accounts allowed). */
export async function upgradeToPro(prisma: PrismaService, restaurantId: string): Promise<void> {
  const pro = await prisma.plan.findUniqueOrThrow({ where: { code: 'pro' } });
  await prisma.subscription.updateMany({ where: { restaurantId }, data: { planId: pro.id, status: 'ACTIVE' } });
}

/**
 * Registers a user and attaches them to the restaurant with a staff role,
 * directly in the DB (the invite flow has its own tests). Upgrades the
 * restaurant to Pro so the account is active.
 */
export async function addStaff(
  t: { http: ReturnType<typeof request>; prisma: PrismaService },
  restaurantId: string,
  role: 'MANAGER' | 'CASHIER' | 'KITCHEN' | 'COURIER',
  email = `${role.toLowerCase()}-${Date.now()}@staff.test`,
): Promise<{ accessToken: string; refreshToken: string; userId: string }> {
  await upgradeToPro(t.prisma, restaurantId);
  const u = await registerAndLogin(t.http, email, role);
  await t.prisma.restaurantMember.create({ data: { restaurantId, userId: u.userId, role } });
  return u;
}
