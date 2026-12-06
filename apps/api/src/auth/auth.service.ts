import { Inject, Injectable } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { randomBytes, randomUUID } from 'node:crypto';
import { AdminPrismaService } from '../prisma/admin-prisma.service';
import { PrismaService } from '../prisma/prisma.service';
import { AppConfig, APP_CONFIG } from '../config';
import { errors } from '../common/errors';
import { TokenService, TokenPair, sha256 } from './token.service';
import { MailerService } from './mailer.service';
import { LoginDto, RegisterDto, TwoFactorLoginDto } from './dto/auth.dto';
import { CacheService } from '../cache/cache.service';
import { verifyTotp } from '../common/totp.util';

/** Pending 2FA logins live 5 minutes in the cache, one-shot. */
const TFA_KEY = (token: string) => `admin-2fa-pending:${token}`;
const TFA_TTL_MS = 5 * 60 * 1000;

export type LoginResult =
  | (TokenPair & { user: { id: string; email: string; name: string } })
  | { requiresTwoFactor: true; twoFactorToken: string };

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly adminDb: AdminPrismaService,
    private readonly tokens: TokenService,
    private readonly mailer: MailerService,
    private readonly cache: CacheService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Uniform 201 whether or not the email exists (no account enumeration). */
  async register(dto: RegisterDto): Promise<{ id: string; email: string; name: string }> {
    const existing = await this.prisma.client.user.findUnique({ where: { email: dto.email } });
    if (existing) {
      // Same 201 and the same body shape as a real signup, carrying only what
      // the caller sent. Returning the real id and the stored name here let
      // anyone confirm an account existed and read its owner's name just by
      // trying to sign up with the address.
      return { id: randomUUID(), email: dto.email, name: dto.name };
    }
    const passwordHash = await bcrypt.hash(dto.password, this.config.bcryptRounds);
    const user = await this.prisma.client.user.create({
      data: { email: dto.email, name: dto.name, passwordHash, locale: dto.locale ?? 'ar' },
    });
    const token = randomBytes(32).toString('hex');
    await this.prisma.client.emailVerification.create({
      data: {
        userId: user.id,
        tokenHash: sha256(token),
        expiresAt: new Date(Date.now() + 24 * 3600 * 1000),
      },
    });
    try {
      await this.mailer.sendVerificationEmail(user.email, token, user.locale);
    } catch {
      // Provider outage must not fail signup; the user can request a new
      // verification email later. The failure is logged by the mailer.
    }
    return { id: user.id, email: user.email, name: user.name };
  }

  async login(dto: LoginDto, meta: { userAgent?: string; ip?: string }): Promise<LoginResult> {
    const user = await this.prisma.client.user.findUnique({ where: { email: dto.email } });
    if (!user) throw errors.invalidCredentials();
    const ok = await bcrypt.compare(dto.password, user.passwordHash);
    if (!ok) throw errors.invalidCredentials();

    // Platform admins with TOTP enabled must prove the second factor before
    // any session exists. The pending token identifies the user for one try.
    const admin = await this.adminDb.platformAdmin.findUnique({ where: { userId: user.id } });
    if (admin?.totpEnabled && admin.totpSecret) {
      const twoFactorToken = randomBytes(24).toString('hex');
      await this.cache.set(TFA_KEY(twoFactorToken), user.id, TFA_TTL_MS);
      return { requiresTwoFactor: true, twoFactorToken };
    }

    return this.finishLogin(user, meta);
  }

  async loginTwoFactor(dto: TwoFactorLoginDto, meta: { userAgent?: string; ip?: string }) {
    const userId = await this.cache.get<string>(TFA_KEY(dto.twoFactorToken));
    if (!userId) throw errors.invalidCredentials();
    const admin = await this.adminDb.platformAdmin.findUnique({
      where: { userId }, include: { user: true },
    });
    if (!admin?.totpEnabled || !admin.totpSecret) throw errors.invalidCredentials();
    if (!verifyTotp(admin.totpSecret, dto.code)) throw errors.invalidCredentials();
    await this.cache.invalidate(TFA_KEY(dto.twoFactorToken));
    return this.finishLogin(admin.user, meta);
  }

  private async finishLogin(
    user: { id: string; email: string; name: string },
    meta: { userAgent?: string; ip?: string },
  ): Promise<TokenPair & { user: { id: string; email: string; name: string } }> {
    const session = await this.prisma.client.session.create({
      data: { userId: user.id, userAgent: meta.userAgent, ip: meta.ip },
    });
    const pair = await this.issuePair(user.id, user.email, session.id);
    return { ...pair, user: { id: user.id, email: user.email, name: user.name } };
  }

  async refresh(refreshToken: string): Promise<TokenPair> {
    const decoded = this.tokens.verifyRefreshToken(refreshToken);
    if (!decoded) throw errors.refreshInvalid();

    const stored = await this.prisma.client.refreshToken.findUnique({
      where: { tokenHash: sha256(refreshToken) },
      include: { session: true },
    });
    if (!stored || stored.expiresAt < new Date()) throw errors.refreshInvalid();

    if (stored.revokedAt || stored.session.revokedAt) {
      // Reuse of a rotated/revoked token: kill the whole family.
      await this.prisma.client.session.update({
        where: { id: stored.sessionId },
        data: { revokedAt: new Date() },
      });
      throw errors.refreshReused();
    }

    const minted = this.tokens.mintRefreshToken(stored.sessionId);
    const [, created] = await this.prisma.$transaction([
      this.prisma.client.refreshToken.update({
        where: { id: stored.id },
        data: { revokedAt: new Date() },
      }),
      this.prisma.client.refreshToken.create({
        data: {
          sessionId: stored.sessionId,
          userId: stored.userId,
          tokenHash: minted.hash,
          expiresAt: minted.expiresAt,
        },
      }),
    ]);
    await this.prisma.client.refreshToken.update({
      where: { id: stored.id },
      data: { replacedById: created.id },
    });

    const user = await this.prisma.client.user.findUniqueOrThrow({ where: { id: stored.userId } });
    return {
      accessToken: this.tokens.signAccessToken(user.id, user.email),
      refreshToken: minted.token,
    };
  }

  async logout(refreshToken: string): Promise<void> {
    const decoded = this.tokens.verifyRefreshToken(refreshToken);
    if (!decoded) return; // logout is idempotent
    await this.prisma.client.session.updateMany({
      where: { id: decoded.sid, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async me(userId: string) {
    const user = await this.prisma.client.user.findUniqueOrThrow({ where: { id: userId } });
    const memberships = await this.adminDb.restaurantMember.findMany({
      where: { userId },
      include: { restaurant: { select: { id: true, name: true, slug: true } } },
    });
    return {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        emailVerified: user.emailVerifiedAt !== null,
      },
      memberships: memberships.map((m) => ({
        role: m.role,
        restaurant: m.restaurant,
      })),
    };
  }

  /** Max password-reset emails one user may trigger per calendar month (UTC). */
  static readonly PASSWORD_EMAIL_MONTHLY_LIMIT = 10;

  async forgotPassword(email: string): Promise<void> {
    const user = await this.prisma.client.user.findUnique({ where: { email } });
    if (!user) return; // uniform 202 at the controller
    // Per-user monthly cap, persisted in DB (not memory): without it one
    // abusive caller could burn the email provider's monthly quota through
    // a single victim address. Unknown emails are never counted (no writes,
    // no enumeration signal in the normal path).
    const month = new Date().toISOString().slice(0, 7); // UTC YYYY-MM
    await this.prisma.client.emailUsage.upsert({
      where: { userId_month: { userId: user.id, month } },
      create: { userId: user.id, month, count: 0 },
      update: {},
    });
    // Atomic claim of one slot: only increments while still under the cap.
    const claimed = await this.prisma.client.emailUsage.updateMany({
      where: { userId: user.id, month, count: { lt: AuthService.PASSWORD_EMAIL_MONTHLY_LIMIT } },
      data: { count: { increment: 1 } },
    });
    if (claimed.count === 0) throw errors.emailMonthlyLimit();
    const token = randomBytes(32).toString('hex');
    await this.prisma.client.passwordReset.create({
      data: {
        userId: user.id,
        tokenHash: sha256(token),
        expiresAt: new Date(Date.now() + 3600 * 1000),
      },
    });
    try {
      await this.mailer.sendPasswordResetEmail(user.email, token, user.locale);
    } catch {
      // Provider outage: the slot stays consumed (prevents retry storms
      // hammering a down provider), the failure is logged by the mailer,
      // and the controller still answers uniformly.
    }
  }

  async resetPassword(token: string, newPassword: string): Promise<void> {
    const record = await this.prisma.client.passwordReset.findUnique({
      where: { tokenHash: sha256(token) },
    });
    if (!record || record.usedAt || record.expiresAt < new Date()) {
      throw errors.tokenInvalid('PASSWORD_RESET');
    }
    const passwordHash = await bcrypt.hash(newPassword, this.config.bcryptRounds);
    await this.prisma.$transaction([
      this.prisma.client.passwordReset.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
      this.prisma.client.user.update({ where: { id: record.userId }, data: { passwordHash } }),
      // Kill every session: old refresh tokens die with the password.
      this.prisma.client.session.updateMany({ where: { userId: record.userId, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
  }

  async verifyEmail(token: string): Promise<void> {
    const record = await this.prisma.client.emailVerification.findUnique({
      where: { tokenHash: sha256(token) },
    });
    if (!record || record.usedAt || record.expiresAt < new Date()) {
      throw errors.tokenInvalid('EMAIL_VERIFICATION');
    }
    await this.prisma.$transaction([
      this.prisma.client.emailVerification.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
      this.prisma.client.user.update({ where: { id: record.userId }, data: { emailVerifiedAt: new Date() } }),
    ]);
  }

  private async issuePair(userId: string, email: string, sessionId: string): Promise<TokenPair> {
    const minted = this.tokens.mintRefreshToken(sessionId);
    await this.prisma.client.refreshToken.create({
      data: { sessionId, userId, tokenHash: minted.hash, expiresAt: minted.expiresAt },
    });
    return {
      accessToken: this.tokens.signAccessToken(userId, email),
      refreshToken: minted.token,
    };
  }
}
