import { Injectable, Logger } from '@nestjs/common';

/**
 * Transactional email. Two transports behind one interface:
 * - Resend (production): RESEND_API_KEY set -> real HTTPS API calls.
 * - Dev log (default): no key -> messages are written to the API log.
 *
 * Links are built from WEB_BASE_URL (public web origin). The raw token is
 * included as text fallback; tokens never appear in API responses.
 */
interface MailCopy { subject: string; [k: string]: string }

const VERIFY_COPY: Record<string, MailCopy> = {
  ar: {
    subject: 'تأكيد بريدك الإلكتروني - MenuSaaS',
    welcome: 'أهلاً بك في MenuSaaS.',
    openLink: 'لتأكيد بريدك الإلكتروني افتح هذا الرابط:',
    fallback: 'لو الرابط لا يعمل، انسخ هذا الرمز في صفحة التأكيد:',
  },
  en: {
    subject: 'Confirm your email - MenuSaaS',
    welcome: 'Welcome to MenuSaaS.',
    openLink: 'To confirm your email address, open this link:',
    fallback: 'If the link does not work, paste this code on the verification page:',
  },
  fr: {
    subject: 'Confirmez votre e-mail - MenuSaaS',
    welcome: 'Bienvenue sur MenuSaaS.',
    openLink: 'Pour confirmer votre adresse e-mail, ouvrez ce lien :',
    fallback: "Si le lien ne fonctionne pas, collez ce code sur la page de vérification :",
  },
};

const RESET_COPY: Record<string, MailCopy> = {
  ar: {
    subject: 'إعادة تعيين كلمة المرور - MenuSaaS',
    requested: 'طلبت إعادة تعيين كلمة المرور لحسابك في MenuSaaS.',
    fallback: 'لو الرابط لا يعمل، انسخ هذا الرمز في صفحة إعادة التعيين:',
    expiry: 'الرابط صالح لمدة ساعة. لو لم تطلب أنت ذلك، تجاهل هذه الرسالة.',
  },
  en: {
    subject: 'Password reset - MenuSaaS',
    requested: 'You asked to reset the password of your MenuSaaS account.',
    fallback: 'If the link does not work, paste this code on the reset page:',
    expiry: 'The link is valid for one hour. If you did not request this, ignore this message.',
  },
  fr: {
    subject: 'Réinitialisation du mot de passe - MenuSaaS',
    requested: 'Vous avez demandé la réinitialisation du mot de passe de votre compte MenuSaaS.',
    fallback: "Si le lien ne fonctionne pas, collez ce code sur la page de réinitialisation :",
    expiry: "Le lien est valable une heure. Si vous n'êtes pas à l'origine de cette demande, ignorez ce message.",
  },
};

const INVITE_COPY: Record<string, MailCopy> = {
  ar: {
    subject: 'دعوة للانضمام إلى فريق {restaurant} - MenuSaaS',
    invited: 'تمت دعوتك للانضمام إلى فريق {restaurant} بدور: {role}.',
    openLink: 'لقبول الدعوة وإنشاء حسابك افتح هذا الرابط:',
    expiry: 'الرابط صالح لمدة 7 أيام.',
  },
  en: {
    subject: 'You are invited to join {restaurant} - MenuSaaS',
    invited: 'You have been invited to join the team of {restaurant} as: {role}.',
    openLink: 'To accept and create your account, open this link:',
    expiry: 'The link is valid for 7 days.',
  },
  fr: {
    subject: 'Invitation à rejoindre {restaurant} - MenuSaaS',
    invited: "Vous êtes invité à rejoindre l'équipe de {restaurant} en tant que : {role}.",
    openLink: 'Pour accepter et créer votre compte, ouvrez ce lien :',
    expiry: 'Le lien est valable 7 jours.',
  },
};

const ROLE_LABEL: Record<string, Record<string, string>> = {
  ar: { MANAGER: 'مدير', CASHIER: 'كاشير', KITCHEN: 'مطبخ', COURIER: 'مندوب توصيل' },
  en: { MANAGER: 'Manager', CASHIER: 'Cashier', KITCHEN: 'Kitchen', COURIER: 'Courier' },
  fr: { MANAGER: 'Gérant', CASHIER: 'Caissier', KITCHEN: 'Cuisine', COURIER: 'Livreur' },
};

@Injectable()
export class MailerService {
  private readonly logger = new Logger('Mailer');
  private readonly apiKey = process.env.RESEND_API_KEY ?? '';
  private readonly from = process.env.MAIL_FROM ?? 'MenuSaaS <onboarding@resend.dev>';
  private readonly webBase = (process.env.WEB_BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');

  get transport(): 'resend' | 'log' {
    return this.apiKey ? 'resend' : 'log';
  }

  async sendVerificationEmail(to: string, token: string, locale = 'ar'): Promise<void> {
    const link = `${this.webBase}/verify-email?token=${token}`;
    const c = VERIFY_COPY[locale] ?? VERIFY_COPY.ar;
    await this.send(to, c.subject, this.wrap(locale, [
      `<p>${c.welcome}</p>`,
      `<p>${c.openLink}</p>`,
      `<p><a href="${link}">${link}</a></p>`,
      `<p>${c.fallback}</p><p><code>${token}</code></p>`,
    ].join('')));
  }

  async sendPasswordResetEmail(to: string, token: string, locale = 'ar'): Promise<void> {
    const link = `${this.webBase}/reset-password?token=${token}`;
    const c = RESET_COPY[locale] ?? RESET_COPY.ar;
    await this.send(to, c.subject, this.wrap(locale, [
      `<p>${c.requested}</p>`,
      `<p><a href="${link}">${link}</a></p>`,
      `<p>${c.fallback}</p><p><code>${token}</code></p>`,
      `<p>${c.expiry}</p>`,
    ].join('')));
  }

  async sendStaffInviteEmail(to: string, token: string, role: string, restaurantName: string, locale = 'ar'): Promise<void> {
    const link = `${this.webBase}/accept-invite?token=${token}`;
    const l = INVITE_COPY[locale] ? locale : 'ar';
    const c = INVITE_COPY[l];
    const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] as string));
    const roleLabel = ROLE_LABEL[l][role] ?? role;
    await this.send(to, c.subject.replace('{restaurant}', restaurantName.replace(/[\r\n]/g, ' ')), this.wrap(l, [
      `<p>${esc(c.invited).replace('{restaurant}', esc(restaurantName)).replace('{role}', esc(roleLabel))}</p>`,
      `<p>${c.openLink}</p>`,
      `<p><a href="${link}">${link}</a></p>`,
      `<p>${c.expiry}</p>`,
    ].join('')));
  }

  /** rtl wrapper for Arabic, ltr otherwise. */
  private wrap(locale: string, inner: string): string {
    const dir = locale === 'ar' ? 'rtl' : 'ltr';
    return `<div dir="${dir}" style="font-family: sans-serif; line-height: 1.7">${inner}</div>`;
  }

  private async send(to: string, subject: string, html: string): Promise<void> {
    if (!this.apiKey) {
      // The body carries live verification and reset links: info log gets the
      // envelope only, the full message is a debug line for local work.
      this.logger.log(`[dev-mail] to=${to} subject=${subject} (log transport, body at debug level)`);
      this.logger.debug(`[dev-mail] to=${to} html=${html}`);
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
