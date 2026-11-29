import { Injectable, Logger } from '@nestjs/common';

/**
 * Dev transport: writes the message to the log. A real provider plugs in
 * behind this interface in Phase 3. Tokens never appear in API responses.
 */
@Injectable()
export class MailerService {
  private readonly logger = new Logger('Mailer');

  sendVerificationEmail(to: string, token: string): void {
    this.logger.log(`[dev-mail] verification email to=${to} token=${token}`);
  }

  sendPasswordResetEmail(to: string, token: string): void {
    this.logger.log(`[dev-mail] password reset email to=${to} token=${token}`);
  }
}
