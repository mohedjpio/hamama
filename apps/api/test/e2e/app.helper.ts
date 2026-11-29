import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { PrismaService } from '../../src/prisma/prisma.service';
import { MailerService } from '../../src/auth/mailer.service';

export interface CapturedMail {
  verificationTokens: Map<string, string>;
  resetTokens: Map<string, string>;
}

export interface TestApp {
  app: INestApplication;
  http: ReturnType<typeof request>;
  prisma: PrismaService;
  mail: CapturedMail;
}

export async function createTestApp(): Promise<TestApp> {
  const mail: CapturedMail = { verificationTokens: new Map(), resetTokens: new Map() };
  const mailerStub = {
    sendVerificationEmail: (to: string, token: string) => { mail.verificationTokens.set(to, token); },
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
  return { app, http: request(app.getHttpServer()), prisma, mail };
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
    .send({ name })
    .expect(201);
  return res.body;
}
