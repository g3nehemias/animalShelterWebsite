import assert from 'node:assert/strict';
import test from 'node:test';
import nodemailer from 'nodemailer';
import { resolveAccountConfig } from '../src/modules/account-config.js';
import { createAccountMailer } from '../src/modules/account-mail.js';
import { writeAudit } from '../src/modules/audit.js';
import { requireOwner, requirePermission, requireRoles, requireVeterinarian } from '../src/modules/authorization.js';
import { hashPassword, verifyPassword } from '../src/modules/passwords.js';
import { createBrowserSecurity } from '../src/modules/sessions.js';
import { activationPurpose, newToken, resetPurpose } from '../src/modules/tokens.js';

test('Argon2id hashes use per-password salts and verify only the supplied password', async () => {
  const password = 'unrelated cabinet raven';
  const first = await hashPassword(password);
  assert.match(first, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  assert.notEqual(first, await hashPassword(password));
  assert.equal(await verifyPassword(first, password), true);
  assert.equal(await verifyPassword(first, 'wrong password'), false);
  assert.equal(await verifyPassword('!', password), false);
});

test('authorization uses hierarchical grants, separate eligibility, and exact resource ownership', () => {
  function apply(middleware, user, request = {}) {
    let called = false;
    middleware(request, { locals: { auth: { user } } }, () => { called = true; });
    assert.equal(called, true);
  }
  const staff = { id: 1, role: 'Staff', staff: { isVeterinarian: true, employmentStatus: 'Active' } };
  const manager = { id: 2, role: 'Manager', staff: { isVeterinarian: false, employmentStatus: 'Active' } };
  const admin = { ...manager, id: 3, role: 'Administrator' };
  const adopter = { id: 4, role: 'Adopter' };
  apply(requirePermission('shelter:operate'), staff);
  apply(requirePermission('shelter:operate'), manager);
  apply(requirePermission('staff-schedules:manage'), admin);
  apply(requirePermission('volunteers:manage'), manager);
  apply(requireRoles('Manager', 'Administrator'), manager);
  apply(requirePermission('internal-users:manage'), admin);
  apply(requireVeterinarian, staff);
  assert.throws(() => apply(requireVeterinarian, { ...staff, staff: { ...staff.staff, employmentStatus: 'Inactive' } }), { status: 403 });
  assert.throws(() => apply(requireVeterinarian, admin), { status: 403 });
  assert.throws(() => apply(requirePermission('shelter:operate'), adopter), { status: 403 });
  assert.throws(() => apply(requirePermission('internal-users:manage'), manager), { status: 403 });
  assert.throws(() => apply(requirePermission('shelter:operate'), undefined), { status: 401 });
  apply(requireOwner((request) => request.ownerId), adopter, { ownerId: 4 });
  assert.throws(() => apply(requireOwner((request) => request.ownerId), adopter, { ownerId: 3 }), { status: 403 });
});

test('configuration confines development mail to loopback and enforces production HTTPS and secure cookies', () => {
  const local = 'http://localhost:5173';
  const production = 'https://shelter.example.invalid';
  const env = { SESSION_SECRET: '0123456789abcdef'.repeat(4), APP_PUBLIC_URL: local, SMTP_HOST: 'ignored.example.invalid' };
  const config = resolveAccountConfig(env, [local]);
  assert.equal(config.smtp.host, '127.0.0.1');
  assert.equal(config.smtp.port, 1025);
  assert.equal(config.smtp.auth, undefined);
  assert.equal(config.activationLifetime, 24 * 60 * 60_000);
  assert.throws(() => resolveAccountConfig({ ...env, SESSION_SECRET: '<placeholder>' }, [local]), /SESSION_SECRET/);
  assert.throws(() => resolveAccountConfig({ ...env, NODE_ENV: 'production' }, [local]), /HTTPS/);
  const secureConfig = resolveAccountConfig({
    ...env, NODE_ENV: 'production', APP_PUBLIC_URL: production, MAIL_MODE: 'smtp', SMTP_FROM: 'test@example.invalid'
  }, [production]);
  assert.equal(secureConfig.smtp.requireTLS, true);
  const browser = createBrowserSecurity(secureConfig);
  browser.setSession({
    cookie(name, value, settings) {
      assert.equal(name, '__Host-asms_session');
      assert.match(value, /^[A-Za-z0-9_-]{43}$/);
      assert.deepEqual(settings, { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 86_400_000 });
    }
  }, newToken());
});

test('Nodemailer builds purpose-specific fragment links using a non-delivering transport', async () => {
  const stream = nodemailer.createTransport({ jsonTransport: true });
  const messages = [];
  const mailer = createAccountMailer({ appUrl: 'https://shelter.example.invalid', from: 'test@example.invalid' },
    { error() { assert.fail('unexpected mail failure'); } },
    { async sendMail(message) { messages.push(JSON.parse((await stream.sendMail(message)).message)); return {}; } });
  const token = newToken();
  assert.equal(await mailer.send(activationPurpose, 'employee@example.invalid', token), true);
  assert.equal(await mailer.send(resetPurpose, 'employee@example.invalid', token), true);
  assert.match(messages[0].text, new RegExp('/activate-account#token=' + token));
  assert.match(messages[1].text, new RegExp('/reset-password#token=' + token));
});

test('audit requires approved event, field, and value combinations', async () => {
  const tx = { auditLog: { create: async ({ data }) => data } };
  const record = await writeAudit(tx, 'ROLE_CHANGED', 1, 2, { role: 'Manager', previousRole: 'secret', token: 'secret' });
  assert.deepEqual(record.changeDetails, { role: 'Manager' });
  assert.throws(() => writeAudit(tx, 'unrecognized', 1, 2), /Unsupported audit action/);
});
