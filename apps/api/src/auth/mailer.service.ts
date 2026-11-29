import { Injectable, Logger } from '@nestjs/common';

/**
 * Transactional email. Two transports behind one interface:
 * - Resend (production): RESEND_API_KEY set -> real HTTPS API calls.
 * - Dev log (default): no key -> messages are written to the API log.
 *
 * Links are built from WEB_BASE_URL (public web origin). The raw token is
 * included as text fallback; tokens never appear in API responses.
 */
@Injectable()
export class MailerService {
  private readonly logger = new Logger('Mailer');
  private readonly apiKey = process.env.RESEND_API_KEY ?? '';
  private readonly from = process.env.MAIL_FROM ?? 'MenuSaaS <onboarding@resend.dev>';
  private readonly webBase = (process.env.WEB_BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');

  get transport(): 'resend' | 'log' {
    return this.apiKey ? 'resend' : 'log';
  }

  async sendVerificationEmail(to: string, token: string): Promise<void> {
    const link = `${this.webBase}/verify-email?token=${token}`;
    await this.send(to, 'تأكيد بريدك الإلكتروني - MenuSaaS', [
      '<p>أهلاً بك في MenuSaaS.</p>',
      `<p>لتأكيد بريدك الإلكتروني افتح هذا الرابط:</p>`,
      `<p><a href="${link}">${link}</a></p>`,
      `<p>لو الرابط لا يعمل، انسخ هذا الرمز في صفحة التأكيد:</p><p><code>${token}</code></p>`,
    ].join(''));
  }

  async sendPasswordResetEmail(to: string, token: string): Promise<void> {
    const link = `${this.webBase}/reset-password?token=${token}`;
    await this.send(to, 'إعادة تعيين كلمة المرور - MenuSaaS', [
      '<p>طلبت إعادة تعيين كلمة المرور لحسابك في MenuSaaS.</p>',
      `<p><a href="${link}">${link}</a></p>`,
      `<p>لو الرابط لا يعمل، انسخ هذا الرمز في صفحة إعادة التعيين:</p><p><code>${token}</code></p>`,
      '<p>الرابط صالح لمدة ساعة. لو لم تطلب أنت ذلك، تجاهل هذه الرسالة.</p>',
    ].join(''));
  }

  private async send(to: string, subject: string, html: string): Promise<void> {
    if (!this.apiKey) {
      this.logger.log(`[dev-mail] to=${to} subject=${subject} html=${html}`);
      return;
    }
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${this.apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ from: this.from, to: [to], subject, html }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      // Never log the key; the body may echo request data only.
      this.logger.error(`Resend send failed: status=${res.status} body=${body.slice(0, 300)}`);
      throw new Error(`MAIL_SEND_FAILED_${res.status}`);
    }
  }
}
