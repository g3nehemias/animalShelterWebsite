import nodemailer from 'nodemailer';
import { activationPurpose } from './tokens.js';

export function createAccountMailer(config, logger, transport = nodemailer.createTransport(config.smtp)) {
  return {
    async send(purpose, email, token) {
      const activating = purpose === activationPurpose;
      const subject = activating ? 'Activate your shelter account' : 'Reset your shelter password';
      const link = new URL(activating ? '/activate-account' : '/reset-password', config.appUrl);
      link.hash = new URLSearchParams({ token }).toString();
      try {
        const result = await transport.sendMail({
          from: config.from, to: email, subject,
          text: subject + '. Open this one-time link to choose a password:\n' + link.href
        });
        return result.accepted === undefined || result.accepted.length > 0;
      } catch {
        logger.error({ event: 'account_mail_delivery_failed' });
        return false;
      }
    }
  };
}
