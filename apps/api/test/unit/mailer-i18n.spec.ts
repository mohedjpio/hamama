import { MailerService } from '../../src/auth/mailer.service';

describe('MailerService locale', () => {
  const mk = () => {
    const m = new MailerService();
    const sent: Array<{ to: string; subject: string; html: string }> = [];
    (m as any).send = async (to: string, subject: string, html: string) => { sent.push({ to, subject, html }); };
    return { m, sent };
  };

  it.each([
    ['ar', 'تأكيد بريدك', 'rtl'],
    ['en', 'Confirm your email', 'ltr'],
    ['fr', 'Confirmez votre e-mail', 'ltr'],
  ])('verification email in %s', async (loc, subj, dir) => {
    const { m, sent } = mk();
    await m.sendVerificationEmail('a@b.com', 'tok123', loc);
    expect(sent[0].subject).toContain(subj);
    expect(sent[0].html).toContain(`dir="${dir}"`);
    expect(sent[0].html).toContain('tok123');
  });

  it.each([
    ['ar', 'إعادة تعيين'],
    ['en', 'Password reset'],
    ['fr', 'Réinitialisation'],
  ])('reset email in %s', async (loc, subj) => {
    const { m, sent } = mk();
    await m.sendPasswordResetEmail('a@b.com', 'tok9', loc);
    expect(sent[0].subject).toContain(subj);
  });

  it('unknown locale falls back to Arabic', async () => {
    const { m, sent } = mk();
    await m.sendVerificationEmail('a@b.com', 't', 'de');
    expect(sent[0].subject).toContain('تأكيد');
  });
});
