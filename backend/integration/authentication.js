import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { createApp } from '../src/app.js';
import { createDatabase } from '../src/database.js';
import { startHttpServer } from '../src/http-server.js';
import { createAccountRoutes } from '../src/modules/account-routes.js';
import { createAnimalRoutes } from '../src/modules/animals.js';
import { createAdoptionRoutes } from '../src/modules/adoption.js';
import { createVolunteerRoutes } from '../src/modules/volunteer.js';
import { createMedicalRoutes } from '../src/modules/medical.js';
import { verifyPassword } from '../src/modules/passwords.js';
import { activationPurpose, digest, hour, minute, newToken, resetPurpose } from '../src/modules/tokens.js';
import { initializeAdministrator } from '../src/modules/users.js';

const origin = 'http://localhost:5173';
const password = 'cabinet river supply spark';
const replacement = 'second cabinet river spark';
const contact = { firstName: 'Test', lastName: 'Account', phone: '555-123-4567' };
const adminEmail = (suffix) => 'administrator-' + suffix + '@example.invalid';
const profile = (email) => ({ ...contact, email, password });

export async function serve(context, database, initialTime = Date.now()) {
  const db = database.client;
  const messages = [];
  const logs = [];
  const logger = { error: (event) => logs.push(event) };
  let now = initialTime;
  const config = { production: false, csrfSecret: Buffer.alloc(32, 41), allowedOrigins: [origin], activationLifetime: 24 * hour };
  const routes = createAccountRoutes({
    db, config, clock: () => new Date(now), logger,
    mailer: { async send(purpose, email, token) { messages.push({ purpose, email, token }); return true; } }
  });
  const app = createApp({ allowedOrigins: config.allowedOrigins,
    routes: [routes, createAnimalRoutes({ db, config }), createAdoptionRoutes({ db, config }),
      createVolunteerRoutes({ db, config, clock: () => new Date(now) }),
      createMedicalRoutes({ db, config, clock: () => new Date(now) })], logger });
  const runtime = await startHttpServer({ app, host: '127.0.0.1', port: 0 });
  context.after(() => runtime.close());
  const base = 'http://127.0.0.1:' + runtime.server.address().port + '/api/v1';

  function browser(others) {
    const cookies = new Map(others?.cookies ?? []);
    const state = { cookies };
    state.request = async (method, path, body, fields = {}) => {
      const headers = { Cookie: [...cookies].map(([name, value]) => name + '=' + value).join('; '), ...fields };
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      const response = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      for (const cookie of response.headers.getSetCookie()) {
        const [pair] = cookie.split(';');
        const [name, value] = pair.split('=');
        if (value) cookies.set(name, value);
        else cookies.delete(name);
      }
      return { status: response.status, headers: response.headers, body: await response.json() };
    };
    state.csrf = async () => {
      const response = await state.request('GET', '/auth/csrf');
      assert.equal(response.status, 200);
      state.token = response.body.data.csrfToken;
    };
    state.write = async (path, data, method = 'POST') => {
      if (!state.token) await state.csrf();
      return state.request(method, path, data, { Origin: origin, 'X-CSRF-Token': state.token });
    };
    state.login = async (email, value = password) => {
      const result = await state.write('/auth/login', { email, password: value });
      if (result.status === 200) await state.csrf();
      return result;
    };
    return state;
  }

  async function mailFor(email, purpose, number = 1) {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const matching = messages.filter((item) => item.email === email && item.purpose === purpose);
      if (matching.length >= number) return matching[number - 1].token;
      await delay(20);
    }
    throw new Error('Expected test email was not captured.');
  }
  return { browser, mailFor, logs, advance: (milliseconds) => { now += milliseconds; } };
}

const code = (response) => response.body.error?.code;

export function registerAuthenticationTests(isolated) {
  test('Phase 2B.2 account workflows against isolated PostgreSQL', async (context) => {
    const database = createDatabase(isolated.runtimeConfiguration);
    const db = database.client;
    context.after(() => database.close());
    let admin;

    await context.test('migrations are checksummed, email normalized, and internal Staff consistency is deferred', async () => {
      const migrations = await db.$queryRaw`SELECT migration_name AS name, checksum FROM _prisma_migrations ORDER BY migration_name`;
      const expected = readdirSync(new URL('../prisma/migrations/', import.meta.url), { withFileTypes: true })
        .filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
      assert.deepEqual(migrations.map(({ name }) => name), expected);
      for (const { name, checksum } of migrations) {
        const sql = readFileSync(new URL('../prisma/migrations/' + name + '/migration.sql', import.meta.url));
        assert.equal(createHash('sha256').update(sql).digest('hex'), checksum);
      }
      await assert.rejects(db.user.create({
        data: { ...contact, email: 'orphan@example.invalid', role: 'Manager', accountStatus: 'Active', passwordHash: 'fixture' }
      }));
      assert.equal(await db.user.count({ where: { email: 'orphan@example.invalid' } }), 0);
      await assert.rejects(db.user.create({
        data: { ...contact, email: 'Upper@example.invalid', role: 'Adopter', accountStatus: 'Active', passwordHash: 'fixture' }
      }));
      await assert.rejects(db.user.update({ where: { id: 101 }, data: { role: 'Manager' } }));
      assert.equal((await db.user.findUnique({ where: { id: 101 } })).role, 'Adopter');
    });

    await context.test('concurrent initial Administrator provisioning creates exactly one usable account and Staff row', async () => {
      const results = await Promise.allSettled(['one', 'two'].map((suffix) => initializeAdministrator(db, profile(adminEmail(suffix)))));
      const success = results.filter((result) => result.status === 'fulfilled');
      assert.equal(success.length, 1);
      assert.equal(results.find((result) => result.status === 'rejected').reason.code, 'ADMINISTRATOR_EXISTS');
      admin = success[0].value;
      assert.equal(admin.role, 'Administrator');
      assert.equal(admin.staff.employmentStatus, 'Active');
      assert.equal(await db.user.count({ where: { role: 'Administrator' } }), 1);
      await assert.rejects(db.staff.delete({ where: { id: admin.staff.id } }));
      assert.equal(await db.staff.count({ where: { id: admin.staff.id } }), 1);
    });

    await context.test('registration validates inputs and arbitrates concurrent normalized duplicate emails', async (t) => {
      const { browser } = await serve(t, database);
      const first = browser();
      const second = browser();
      const input = profile('  Case-Registration@Example.invalid ');
      assert.equal(code(await first.write('/auth/register', { ...input, role: 'Administrator' })), 'VALIDATION_ERROR');
      assert.equal(code(await first.write('/auth/register', { ...input, accountStatus: 'Active' })), 'VALIDATION_ERROR');
      assert.equal(code(await first.write('/auth/register', { ...input, password: 'short' })), 'VALIDATION_ERROR');
      assert.equal(code(await first.write('/auth/register', { ...input, password: 'x'.repeat(129) })), 'VALIDATION_ERROR');
      const results = await Promise.all([
        first.write('/auth/register', input),
        second.write('/auth/register', { ...input, email: 'case-registration@example.invalid' })
      ]);
      assert.deepEqual(results.map((result) => result.status).sort(), [201, 409]);
      const user = results.find((result) => result.status === 201).body.data.user;
      assert.equal(user.fullName, 'Test Account');
      assert.equal(user.email, 'case-registration@example.invalid');
      assert.equal(user.role, 'Adopter');
      assert.equal(user.passwordHash, undefined);
      const stored = await db.user.findUnique({ where: { id: user.id } });
      assert.equal(await verifyPassword(stored.passwordHash, password), true);
    });

    await context.test('generic failed login, durable concurrent lockout, and reset after the restriction window', async (t) => {
      const server = await serve(t, database);
      const client = server.browser();
      const email = 'lockout@example.invalid';
      assert.equal((await client.write('/auth/register', profile(email))).status, 201);
      const unknown = await client.login('unknown@example.invalid', 'wrong');
      const attempts = await Promise.all(Array.from({ length: 7 }, () => client.login(email, 'wrong')));
      for (const attempt of attempts) assert.deepEqual(attempt.body, unknown.body);
      const locked = await db.user.findUnique({ where: { email } });
      assert.equal(locked.failedLoginAt.length, 5);
      assert.ok(locked.loginRestrictedUntil instanceof Date);
      const freshRouter = await serve(t, database);
      assert.deepEqual((await freshRouter.browser().login(email)).body, unknown.body);
      server.advance(15 * minute + 1);
      assert.equal((await client.login(email)).status, 200);
      assert.deepEqual((await db.user.findUnique({ where: { email } })).failedLoginAt, []);
      assert.equal((await db.user.findUnique({ where: { email } })).loginRestrictedUntil, null);
    });

    await context.test('CSRF enforces allowed origin and cookie binding; sessions rotate, expire, and revoke', async (t) => {
      const server = await serve(t, database);
      const first = server.browser();
      const email = 'sessions@example.invalid';
      const input = profile(email);
      await first.csrf();
      assert.equal(code(await first.request('POST', '/auth/register', input, { 'X-CSRF-Token': first.token })), 'ORIGIN_NOT_ALLOWED');
      assert.equal(code(await first.request('POST', '/auth/register', input, { Origin: 'http://unapproved.invalid' })), 'ORIGIN_NOT_ALLOWED');
      assert.equal(code(await first.request('POST', '/auth/register', input, { Origin: origin })), 'CSRF_INVALID');
      assert.equal(code(await first.request('POST', '/auth/register', input, { Origin: origin, 'X-CSRF-Token': first.token.replace(/.$/, '!') })), 'CSRF_INVALID');
      assert.equal(code(await server.browser().request('POST', '/auth/register', input, { Origin: origin, 'X-CSRF-Token': first.token })), 'CSRF_INVALID');
      assert.equal((await first.write('/auth/register', input)).status, 201);
      const fixed = newToken();
      first.cookies.set('asms_session', fixed);
      await first.csrf();
      const oldCsrf = first.token;
      const login = await first.login(email);
      assert.equal(login.status, 200);
      const userId = login.body.data.user.id;
      const cookie = login.headers.getSetCookie().find((value) => value.startsWith('asms_session='));
      assert.match(cookie, /HttpOnly/i);
      assert.match(cookie, /SameSite=Lax/i);
      assert.match(cookie, /Max-Age=86400/i);
      assert.notEqual(first.cookies.get('asms_session'), fixed);
      const digestOnly = await db.session.findFirst({ where: { userId } });
      assert.equal(digestOnly.idHash, digest(first.cookies.get('asms_session')));
      assert.deepEqual(digestOnly.data, {});
      assert.equal(code(await first.request('POST', '/auth/session/activity', {}, { Origin: origin, 'X-CSRF-Token': oldCsrf })), 'CSRF_INVALID');
      const previousBrowser = server.browser(first);
      await first.login(email);
      assert.equal((await previousBrowser.request('GET', '/me')).status, 401);

      server.advance(29 * minute);
      assert.equal((await first.request('GET', '/me')).status, 200);
      server.advance(minute);
      assert.equal((await first.request('GET', '/me')).status, 401);
      await first.login(email);
      server.advance(29 * minute);
      assert.equal((await first.write('/auth/session/activity', {})).status, 200);
      server.advance(15 * minute);
      assert.equal((await first.request('GET', '/me')).status, 200);
      await db.session.update({ where: { idHash: digest(first.cookies.get('asms_session')) },
        data: { createdAt: new Date(digestOnly.createdAt.getTime() + 74 * minute - 24 * hour) } });
      assert.equal((await first.request('GET', '/me')).status, 401);
      await first.login(email);
      const current = server.browser(first);
      const logout = await first.write('/auth/logout', {});
      assert.equal(logout.status, 200);
      assert.equal(first.cookies.has('asms_session'), false);
      assert.equal((await current.request('GET', '/me')).status, 401);
    });

    await context.test('IP rate limiter ignores supplied forwarding addresses', async (t) => {
      const { browser } = await serve(t, database);
      const client = browser();
      for (let sequence = 0; sequence < 40; sequence += 1) {
        const response = await client.request('GET', '/auth/csrf', undefined, { 'X-Forwarded-For': '192.0.2.' + sequence });
        assert.equal(response.status, 200);
      }
      const blocked = await client.request('GET', '/auth/csrf', undefined, { 'X-Forwarded-For': '198.51.100.1' });
      assert.equal(blocked.status, 429);
      assert.equal(code(blocked), 'RATE_LIMITED');
    });

    await context.test('profiles permit personal updates, deny mass assignment, and preserve account isolation', async (t) => {
      const { browser } = await serve(t, database);
      const first = browser();
      const second = browser();
      const firstEmail = 'profile-one@example.invalid';
      const secondEmail = 'profile-two@example.invalid';
      await first.write('/auth/register', profile(firstEmail));
      await second.write('/auth/register', profile(secondEmail));
      const firstUser = (await first.login(firstEmail)).body.data.user;
      const secondUser = (await second.login(secondEmail)).body.data.user;
      for (const input of [{ role: 'Administrator' }, { email: 'another@example.invalid' }, { accountStatus: 'Active' },
        { passwordHash: 'secret' }, { isVeterinarian: true }, { employmentStatus: 'Active' }, { id: secondUser.id }]) {
        assert.equal(code(await first.write('/me', input, 'PATCH')), 'VALIDATION_ERROR');
      }
      const changed = await first.write('/me', { firstName: 'Updated', city: 'Shelter City' }, 'PATCH');
      assert.equal(changed.body.data.user.id, firstUser.id);
      assert.equal(changed.body.data.user.fullName, 'Updated Account');
      assert.equal((await second.request('GET', '/me')).body.data.user.firstName, 'Test');
      assert.equal((await first.request('GET', '/staff/users')).status, 403);
    });

    await context.test('password recovery expires, isolates purpose, consumes atomically, and revokes every session', async (t) => {
      const server = await serve(t, database);
      const client = server.browser();
      const other = server.browser();
      const email = 'recovery@example.invalid';
      await client.write('/auth/register', profile(email));
      await client.login(email);
      const started = await client.write('/auth/password-reset/request', { email });
      assert.equal(started.status, 202);
      assert.deepEqual(started.body, { success: true, data: {} });
      const expired = await server.mailFor(email, resetPurpose);
      server.advance(30 * minute + 1);
      assert.equal(code(await client.write('/auth/password-reset/confirm', { token: expired, password: replacement })), 'INVALID_TOKEN');
      await client.login(email);
      await other.login(email);
      await client.write('/auth/password-reset/request', { email });
      const token = await server.mailFor(email, resetPurpose, 2);
      const stored = await db.passwordResetToken.findUnique({ where: { tokenHash: digest(token) } });
      assert.equal(stored.purpose, resetPurpose);
      assert.equal(stored.expiresAt.getTime() - stored.createdAt.getTime(), 30 * minute);
      assert.equal(code(await client.write('/auth/activation/confirm', { token, password: replacement })), 'INVALID_TOKEN');
      const sessionBeforeReset = server.browser(client);
      const confirmed = await Promise.all([client, other].map((browser) =>
        browser.write('/auth/password-reset/confirm', { token, password: replacement })));
      assert.deepEqual(confirmed.map((response) => response.status).sort(), [200, 400]);
      assert.equal((await sessionBeforeReset.request('GET', '/me')).status, 401);
      assert.equal((await other.request('GET', '/me')).status, 401);
      await client.csrf();
      assert.equal(code(await client.write('/auth/password-reset/confirm', { token, password: replacement })), 'INVALID_TOKEN');
      assert.deepEqual((await client.write('/auth/password-reset/request', { email: 'nobody@example.invalid' })).body, started.body);
      assert.equal((await client.login(email)).status, 401);
      assert.equal((await client.login(email, replacement)).status, 200);
    });

    await context.test('internal endpoints provision, resend, activate, paginate and revoke sessions on security changes', async (t) => {
      const server = await serve(t, database);
      const administrator = server.browser();
      const employee = server.browser();
      assert.equal((await administrator.login(admin.email)).status, 200);
      const email = 'employee@example.invalid';
      const payload = { ...contact, email, role: 'Staff', position: 'Animal Care' };
      assert.equal(code(await administrator.write('/staff/users', { ...payload, password })), 'VALIDATION_ERROR');
      const result = await administrator.write('/staff/users', payload);
      assert.equal(result.status, 201);
      const { user, delivery } = result.body.data;
      assert.equal(user.accountStatus, 'PendingActivation');
      assert.equal(user.staff.position, 'Animal Care');
      assert.equal(delivery, 'sent');
      assert.equal(user.passwordHash, undefined);
      const path = '/staff/users/' + user.id;
      assert.equal(code(await administrator.write(path, { accountStatus: 'Active' }, 'PATCH')), 'ACTIVATION_UNAVAILABLE');
      const blocked = await employee.login(email);
      assert.equal(code(blocked), 'INVALID_CREDENTIALS');

      const first = await server.mailFor(email, activationPurpose);
      assert.equal((await administrator.write(path + '/activation/resend')).status, 202);
      const second = await server.mailFor(email, activationPurpose, 2);
      assert.notEqual(first, second);
      assert.equal(code(await employee.write('/auth/activation/confirm', { token: first, password })), 'INVALID_TOKEN');
      assert.equal(code(await employee.write('/auth/password-reset/confirm', { token: second, password })), 'INVALID_TOKEN');
      assert.equal((await employee.write('/auth/activation/confirm', { token: second, password })).status, 200);
      assert.equal(code(await employee.write('/auth/activation/confirm', { token: second, password })), 'INVALID_TOKEN');
      assert.equal((await employee.login(email)).status, 200);
      assert.equal((await employee.request('GET', '/staff/users')).status, 403);
      const list = (await administrator.request('GET', '/staff/users?page=1&limit=2')).body.data;
      assert.equal(list.items.length, 2);
      assert.ok(list.total >= 2);
      assert.equal((await administrator.request('GET', path)).body.data.user.id, user.id);
      assert.equal((await administrator.request('GET', '/staff/users/2147483647')).status, 404);
      const changed = await administrator.write(path, { role: 'Manager', isVeterinarian: true }, 'PATCH');
      assert.equal(changed.status, 200);
      assert.equal(changed.body.data.user.role, 'Manager');
      assert.equal(changed.body.data.user.staff.isVeterinarian, true);
      assert.equal((await employee.request('GET', '/me')).status, 401);
      assert.equal((await employee.login(email)).status, 200);
      assert.equal((await employee.request('GET', '/staff/users')).status, 403);
      assert.equal((await administrator.write(path, { employmentStatus: 'Inactive' }, 'PATCH')).status, 200);
      assert.equal((await employee.request('GET', '/me')).status, 401);
      assert.deepEqual((await employee.login(email)).body, blocked.body);
      assert.equal((await administrator.write(path, { accountStatus: 'Inactive' }, 'PATCH')).status, 200);
      assert.equal((await administrator.request('GET', path)).body.data.user.accountStatus, 'Inactive');
    });

    await context.test('activation has an absolute expiry and employee email can be resent', async (t) => {
      const server = await serve(t, database);
      const administrator = server.browser();
      await administrator.login(admin.email);
      const email = 'activation-expiry@example.invalid';
      const provisioned = await administrator.write('/staff/users', { ...contact, email, role: 'Manager', position: 'Shelter Manager' });
      const token = await server.mailFor(email, activationPurpose);
      const record = await db.passwordResetToken.findUnique({ where: { tokenHash: digest(token) } });
      assert.equal(record.expiresAt.getTime() - record.createdAt.getTime(), 24 * hour);
      server.advance(24 * hour);
      const employee = server.browser();
      assert.equal(code(await employee.write('/auth/activation/confirm', { token, password })), 'INVALID_TOKEN');
      assert.equal((await employee.login(email)).status, 401);
      await administrator.login(admin.email);
      assert.equal((await administrator.write('/staff/users/' + provisioned.body.data.user.id + '/activation/resend')).status, 202);
      assert.equal((await employee.write('/auth/activation/confirm', { token: await server.mailFor(email, activationPurpose, 2), password })).status, 200);
    });

    await context.test('last usable Administrator protection survives concurrent deactivations', async (t) => {
      const server = await serve(t, database);
      const first = server.browser();
      await first.login(admin.email);
      const firstPath = '/staff/users/' + admin.id;
      for (const change of [{ role: 'Manager' }, { employmentStatus: 'Inactive' }, { accountStatus: 'Inactive' }]) {
        assert.equal(code(await first.write(firstPath, change, 'PATCH')), 'LAST_ADMINISTRATOR');
      }
      const email = 'second-admin@example.invalid';
      const created = await first.write('/staff/users', { ...contact, email, role: 'Administrator', position: 'System Administrator' });
      assert.equal(code(await first.write(firstPath, { accountStatus: 'Inactive' }, 'PATCH')), 'LAST_ADMINISTRATOR');
      const second = server.browser();
      const activated = await second.write('/auth/activation/confirm', { token: await server.mailFor(email, activationPurpose), password });
      assert.equal(activated.status, 200);
      assert.equal((await second.login(email)).status, 200);
      const secondPath = '/staff/users/' + created.body.data.user.id;
      const changes = await Promise.all([first.write(firstPath, { accountStatus: 'Inactive' }, 'PATCH'),
        second.write(secondPath, { accountStatus: 'Inactive' }, 'PATCH')]);
      assert.deepEqual(changes.map((result) => result.status).sort(), [200, 409]);
      assert.equal(await db.user.count({ where: { role: 'Administrator', accountStatus: 'Active' } }), 1);
    });

    await context.test('audit writes roll back account writes and retain only approved details', async (t) => {
      const { browser, logs } = await serve(t, database);
      const email = 'rollback@example.invalid';
      await db.$executeRaw`ALTER TABLE audit_logs ADD CONSTRAINT integration_audit_failure CHECK (action <> 'REGISTERED') NOT VALID`;
      try {
        const response = await browser().write('/auth/register', profile(email));
        assert.deepEqual(response.body, { success: false, error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' } });
        assert.equal(await db.user.count({ where: { email } }), 0);
        assert.deepEqual(logs, [{ event: 'request_error', requestId: response.headers.get('x-request-id'), status: 500, code: 'INTERNAL_ERROR' }]);
      } finally {
        await db.$executeRaw`ALTER TABLE audit_logs DROP CONSTRAINT integration_audit_failure`;
      }
      const rows = await db.auditLog.findMany({ select: { action: true, changeDetails: true } });
      for (const action of ['REGISTERED', 'SIGNED_IN', 'PASSWORD_RESET', 'EMPLOYEE_PROVISIONED', 'ROLE_CHANGED',
        'ACCOUNT_STATUS_CHANGED', 'EMPLOYMENT_STATUS_CHANGED', 'VETERINARIAN_ELIGIBILITY_CHANGED', 'EMPLOYEE_ACTIVATED']) {
        assert.ok(rows.some((row) => row.action === action), action);
      }
      const allowed = new Set(['previousRole', 'role', 'previousStatus', 'status', 'previousEligibility', 'eligible']);
      for (const { changeDetails } of rows) assert.ok(Object.keys(changeDetails).every((key) => allowed.has(key)));
    });
  });
}
