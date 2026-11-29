import { jest } from '@jest/globals';
import { MailerService } from '../../src/auth/mailer.service';

describe('MailerService transports', () => {
  const saved = { ...process.env };
  afterEach(() => { process.env = { ...saved }; jest.restoreAllMocks(); });

  it('uses the log transport when RESEND_API_KEY is absent', async () => {
    delete process.env.RESEND_API_KEY;
    const m = new MailerService();
    expect(m.transport).toBe('log');
    const fetchSpy = jest.spyOn(globalThis, 'fetch');
    await m.sendPasswordResetEmail('a@b.c', 'tok');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('posts to the Resend API with the bearer key when configured', async () => {
    process.env.RESEND_API_KEY = 're_test_key';
    process.env.MAIL_FROM = 'MenuSaaS <no-reply@example.com>';
    process.env.WEB_BASE_URL = 'https://app.example.com';
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('{"id":"email_123"}', { status: 200 }),
    );
    const m = new MailerService();
    expect(m.transport).toBe('resend');
    await m.sendPasswordResetEmail('a@b.c', 'tok123');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer re_test_key');
    const body = JSON.parse(init.body as string);
    expect(body.from).toBe('MenuSaaS <no-reply@example.com>');
    expect(body.to).toEqual(['a@b.c']);
    expect(body.html).toContain('https://app.example.com/reset-password?token=tok123');
  });

  it('throws on a Resend API error (caller decides how to handle)', async () => {
    process.env.RESEND_API_KEY = 're_test_key';
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"error":"bad"}', { status: 422 }));
    const m = new MailerService();
    await expect(m.sendVerificationEmail('a@b.c', 'tok')).rejects.toThrow('MAIL_SEND_FAILED_422');
  });
});
