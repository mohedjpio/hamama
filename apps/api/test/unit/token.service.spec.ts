import { JwtService } from '@nestjs/jwt';
import { TokenService, sha256 } from '../../src/auth/token.service';
import { AppConfig } from '../../src/config';

const config: AppConfig = {
  nodeEnv: 'test',
  port: 0,
  prefix: 'api/v1',
  databaseUrl: 'postgresql://x',
  jwtAccessSecret: 'a'.repeat(32),
  jwtRefreshSecret: 'b'.repeat(32),
  accessTokenTtlSeconds: 900,
  refreshTokenTtlDays: 30,
  bcryptRounds: 4,
};

describe('TokenService', () => {
  const tokens = new TokenService(new JwtService({}), config);

  it('signs and verifies refresh tokens', () => {
    const { token, hash } = tokens.mintRefreshToken('session-1');
    expect(sha256(token)).toBe(hash);
    expect(tokens.verifyRefreshToken(token)).toEqual({ sid: 'session-1' });
    expect(token).not.toContain('session-1.'); // JWT-encoded, not plaintext
  });

  it('rejects tampered tokens', () => {
    const { token } = tokens.mintRefreshToken('session-1');
    const tampered = token.slice(0, -2) + 'xx';
    expect(tokens.verifyRefreshToken(tampered)).toBeNull();
  });

  it('rejects tokens signed with the wrong secret', () => {
    const other = new JwtService({}).sign(
      { sid: 's' },
      { secret: 'c'.repeat(32), expiresIn: '1d' },
    );
    expect(tokens.verifyRefreshToken(other)).toBeNull();
  });

  it('hash is opaque: raw token cannot be derived from stored hash', () => {
    const { token, hash } = tokens.mintRefreshToken('session-2');
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).not.toContain(token.slice(0, 20));
  });
});
