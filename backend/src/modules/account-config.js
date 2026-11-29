import { z } from 'zod';
import { hour } from './tokens.js';

export function resolveAccountConfig(env, allowedOrigins) {
  const production = env.NODE_ENV === 'production';
  if (!/^[a-f0-9]{64}$/i.test(env.SESSION_SECRET ?? '') || /^([a-f0-9])\1{63}$/i.test(env.SESSION_SECRET)) {
    throw new Error('SESSION_SECRET must be a randomly generated 32-byte hexadecimal value.');
  }
  const appUrl = URL.parse(env.APP_PUBLIC_URL ?? '');
  if (!appUrl || env.APP_PUBLIC_URL !== appUrl.origin || !allowedOrigins.includes(appUrl.origin)
    || (appUrl.protocol !== 'https:' && (production || appUrl.protocol !== 'http:'))) {
    throw new Error('APP_PUBLIC_URL must be an approved HTTP(S) browser origin. Production requires HTTPS.');
  }
  const activationHours = Number(env.EMPLOYEE_ACTIVATION_HOURS ?? '24');
  if (!Number.isInteger(activationHours) || activationHours < 1 || activationHours > 168) {
    throw new Error('EMPLOYEE_ACTIVATION_HOURS must be an integer from 1 through 168.');
  }

  const mode = env.MAIL_MODE ?? 'local';
  if (!['local', 'smtp'].includes(mode) || (production && mode !== 'smtp')) {
    throw new Error('MAIL_MODE must be local or smtp. Production requires smtp.');
  }
  const local = mode === 'local';
  const port = Number(local ? env.MAIL_CAPTURE_PORT ?? '1025' : env.SMTP_PORT ?? '587');
  const from = local ? 'shelter@example.invalid' : env.SMTP_FROM;
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !z.email().safeParse(from).success) {
    throw new Error('Set a valid mail port and SMTP sender address.');
  }
  if (!local && (!env.SMTP_HOST || Boolean(env.SMTP_USER) !== Boolean(env.SMTP_PASSWORD)
    || !['true', 'false'].includes(env.SMTP_SECURE ?? 'false'))) {
    throw new Error('Set SMTP_HOST, SMTP_SECURE, and both SMTP credentials if authentication is required.');
  }
  const secure = !local && env.SMTP_SECURE === 'true';
  return {
    production, allowedOrigins, csrfSecret: Buffer.from(env.SESSION_SECRET, 'hex'), appUrl: appUrl.origin,
    activationLifetime: activationHours * hour, from,
    smtp: {
      host: local ? '127.0.0.1' : env.SMTP_HOST,
      port, secure, ignoreTLS: local, requireTLS: !local && !secure,
      auth: !local && env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
      connectionTimeout: 5_000, greetingTimeout: 5_000, socketTimeout: 10_000,
      disableFileAccess: true, disableUrlAccess: true
    }
  };
}
