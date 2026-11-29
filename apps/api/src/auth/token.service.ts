import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { AppConfig, APP_CONFIG } from '../config';

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

@Injectable()
export class TokenService {
  constructor(
    private readonly jwt: JwtService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  signAccessToken(userId: string, email: string): string {
    return this.jwt.sign(
      { sub: userId, email },
      { secret: this.config.jwtAccessSecret, expiresIn: this.config.accessTokenTtlSeconds },
    );
  }

  /**
   * The refresh token is "<sessionId>.<random>" signed in a JWT wrapper so
   * expiry is self-verifying; only its SHA-256 hash is stored.
   */
  mintRefreshToken(sessionId: string): { token: string; hash: string; expiresAt: Date } {
    const opaque = `${sessionId}.${randomUUID()}.${randomBytes(24).toString('hex')}`;
    // jsonwebtoken v9 types: a plain `string` is no longer accepted for
    // expiresIn; a number is seconds. Same TTL, typed safely.
    const expiresInSeconds = this.config.refreshTokenTtlDays * 24 * 3600;
    const token = this.jwt.sign({ sid: sessionId, t: opaque }, {
      secret: this.config.jwtRefreshSecret,
      expiresIn: expiresInSeconds,
    });
    const expiresAt = new Date(Date.now() + this.config.refreshTokenTtlDays * 24 * 3600 * 1000);
    return { token, hash: sha256(token), expiresAt };
  }

  verifyRefreshToken(token: string): { sid: string } | null {
    try {
      const payload = this.jwt.verify<{ sid: string }>(token, {
        secret: this.config.jwtRefreshSecret,
      });
      return { sid: payload.sid };
    } catch {
      return null;
    }
  }
}
