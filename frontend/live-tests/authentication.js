import assert from 'node:assert/strict';
import process from 'node:process';
import { after, before, test } from 'node:test';
import { chromium, expect } from '@playwright/test';
import { IntegrationDatabase } from '../../backend/integration/database.js';
import { createDatabase } from '../../backend/src/database.js';
import { initializeAdministrator } from '../../backend/src/modules/users.js';
import {
  cleanTestMail, primarySnapshot, readMailLink, sanitized, testAddress, testPassword, withLiveServers
} from './environment.js';

const isolated = new IntegrationDatabase();
const phone = '555-123-4567';
const administrator = { firstName: 'Live', lastName: 'Administrator', email: testAddress('admin'), phone, password: testPassword() };
const activationSubject = 'Activate your shelter account';
const resetSubject = 'Reset your shelter password';
let database;
let browser;
let baseline;

before(async () => {
  try {
    baseline = await primarySnapshot();
    await isolated.setUp();
    database = createDatabase(isolated.runtimeConfiguration);
    const [identity] = await database.client.$queryRaw`SELECT current_database() AS name`;
    assert.equal(identity.name, isolated.runtimeConfiguration.target.database);
    const account = await initializeAdministrator(database.client, administrator);
    assert.equal(account.role, 'Administrator');
    delete process.env.DEBUG;
    delete process.env.PWDEBUG;
    browser = await chromium.launch({ channel: process.env.ASMS_TEST_BROWSER_CHANNEL || undefined });
  } catch (error) {
    throw sanitized(error);
  }
});

after(async () => {
  const closed = await Promise.allSettled([browser?.close(), database?.close()]);
  const cleanup = await Promise.allSettled([isolated.cleanUp(), cleanTestMail(), baseline && primarySnapshot()]);
  const failures = [...closed, ...cleanup].flatMap((outcome) => outcome.status === 'rejected' ? [sanitized(outcome.reason)] : []);
  if (cleanup[1].status === 'fulfilled') console.log(`Removed ${cleanup[1].value} run-scoped Mailpit messages.`);
  if (baseline && cleanup[2].status === 'fulfilled') {
    const { fingerprints, administratorCount } = cleanup[2].value;
    const changes = [...new Set([...baseline.fingerprints.keys(), ...fingerprints.keys()])]
      .filter((name) => baseline.fingerprints.get(name) !== fingerprints.get(name));
    if (changes.length || administratorCount !== baseline.administratorCount) {
      failures.push(new Error(`Primary read-only snapshots differed for: ${changes.join(', ') || 'Administrator count'}.`));
    } else {
      console.log(`Primary before/after fingerprints match for all ${fingerprints.size} public tables and sequences, including the existing Administrator (${administratorCount}).`);
    }
  }
  if (failures.length) throw new AggregateError(failures, 'Live suite cleanup or isolation verification failed.');
});

function live(name, run) {
  test(name, async () => {
    try {
      await withLiveServers(isolated, database, async (servers) => {
        const contexts = [];
        const newPage = async () => {
          const context = await browser.newContext({ baseURL: servers.origin });
          contexts.push(context);
          context.setDefaultTimeout(7_000);
          context.setDefaultNavigationTimeout(12_000);
          return context.newPage();
        };
        try {
          await run({ ...servers, newPage });
        } finally {
          await Promise.all(contexts.map((context) => context.close()));
        }
      });
    } catch (error) {
      throw sanitized(error);
    }
  });
}

const heading = (page, name) => page.getByRole('heading', { name, exact: true });
const button = (page, name) => page.getByRole('button', { name, exact: true });
const statusMessage = (page, text) => page.getByRole('status').filter({ hasText: text });
const alertMessage = (page, text) => page.getByRole('alert').filter({ hasText: text });

async function goto(page, destination) {
  await page.goto(destination, { waitUntil: 'domcontentloaded' });
}

async function withResponse(page, method, path, action) {
  const [response] = await Promise.all([
    page.waitForResponse((candidate) => candidate.request().method() === method && new URL(candidate.url()).pathname === `/api/v1${path}`),
    action()
  ]);
  return response.status();
}

async function apiStatus(page, path) {
  return page.evaluate(async (path) => {
    const response = await fetch(`/api/v1${path}`, { credentials: 'include' });
    await response.body?.cancel();
    return response.status;
  }, path);
}

async function register(page, email, password) {
  await goto(page, '/register');
  await page.getByLabel('First Name').fill('Live');
  await page.getByLabel('Last Name').fill('Adopter');
  await page.getByLabel('Email Address').fill(email);
  await page.getByLabel('Phone Number').fill(phone);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByLabel('Confirm Password').fill(password);
  assert.equal(await withResponse(page, 'POST', '/auth/register', () => button(page, 'Create Account').click()), 201);
  await expect(statusMessage(page, 'Your account was created')).toBeVisible();
}

async function signIn(page, email, password) {
  await page.getByLabel('Email Address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  return withResponse(page, 'POST', '/auth/login', () => button(page, 'Sign In').click());
}

async function confirmLink(page, link, password, endpoint) {
  await goto(page, link);
  await expect.poll(() => new URL(page.url()).hash === '').toBe(true);
  await page.getByLabel('New Password').fill(password);
  await page.getByLabel('Confirm Password').fill(password);
  return withResponse(page, 'POST', endpoint, () => button(page, 'Set Password').click());
}

async function addEmployee(page, role, email) {
  await button(page, '+ Add User').click();
  await page.getByLabel('First Name').fill('Live');
  await page.getByLabel('Last Name').fill(role);
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Phone', { exact: true }).fill(phone);
  await page.getByLabel('Position').fill('Live test position');
  await page.getByLabel('Role', { exact: true }).selectOption(role);
  assert.equal(await withResponse(page, 'POST', '/staff/users', () => button(page, 'Add User').click()), 201);
  await expect(statusMessage(page, 'activation email sent')).toBeVisible();
  const card = page.locator('.user-card').filter({ hasText: email });
  await expect(card.getByText('Pending activation', { exact: true })).toBeVisible();
  return card;
}

live('Adopter registration, login, session refresh, persisted profile, logout and protected routes', async ({ newPage }) => {
  const page = await newPage();
  const email = testAddress('adopter');
  const password = testPassword();
  await goto(page, '/account');
  await expect(heading(page, 'Welcome Back!')).toBeVisible();
  assert.equal(await apiStatus(page, '/me'), 401);
  await register(page, email, password);
  assert.equal(await apiStatus(page, '/me'), 401);
  assert.equal(await signIn(page, email, testPassword()), 401);
  await expect(alertMessage(page, 'Email or password is incorrect.')).toBeVisible();
  assert.equal(await signIn(page, email, password), 200);
  await expect(heading(page, 'Featured Animals')).toBeVisible();
  await button(page, 'Account').click();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByLabel('Email Address')).toHaveValue(email);
  assert.equal(await apiStatus(page, '/me'), 200);
  await button(page, 'Edit Information').click();
  await page.getByLabel('City').fill('Springfield');
  assert.equal(await withResponse(page, 'PATCH', '/me', () => button(page, 'Save Changes').click()), 200);
  await expect(statusMessage(page, 'Account information saved')).toBeVisible();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByLabel('City')).toHaveValue('Springfield');
  assert.equal((await database.client.user.findUnique({ where: { email }, select: { city: true } })).city, 'Springfield');
  assert.equal(await apiStatus(page, '/staff/users'), 403);
  assert.equal(await withResponse(page, 'POST', '/auth/logout', () => button(page, 'Log Out').click()), 200);
  await goto(page, '/account');
  await expect(heading(page, 'Welcome Back!')).toBeVisible();
  assert.equal(await apiStatus(page, '/me'), 401);
  assert.equal(await apiStatus(page, '/staff/users'), 401);
});

live('Mailpit password recovery, successful reset, and rejection of a replayed link', async ({ origin, newPage }) => {
  const page = await newPage();
  const email = testAddress('recovery');
  const oldPassword = testPassword();
  const newPassword = testPassword();
  await register(page, email, oldPassword);
  const existingSession = await newPage();
  await goto(existingSession, '/login');
  assert.equal(await signIn(existingSession, email, oldPassword), 200);
  assert.equal(await withResponse(existingSession, 'POST', '/auth/session/activity',
    () => button(existingSession, 'Account').click()), 200);
  await button(existingSession, 'Edit Information').click();
  await existingSession.getByLabel('City').fill('Springfield');

  await button(page, 'Forgot password?').click();
  await page.getByLabel('Email Address').fill(email);
  assert.equal(await withResponse(page, 'POST', '/auth/password-reset/request', () => button(page, 'Send Reset Link').click()), 202);
  await expect(statusMessage(page, 'If an eligible account exists')).toBeVisible();
  const { link } = await readMailLink({ email, subject: resetSubject, origin, path: '/reset-password' });
  assert.equal(await confirmLink(page, link, newPassword, '/auth/password-reset/confirm'), 200);
  await expect(statusMessage(page, 'Your password was reset')).toBeVisible();
  assert.equal(await withResponse(existingSession, 'PATCH', '/me', () => button(existingSession, 'Save Changes').click()), 401);
  await expect(statusMessage(existingSession, 'Your session ended.')).toBeVisible();
  await expect(heading(existingSession, 'Welcome Back!')).toBeVisible();
  assert.equal(await confirmLink(page, link, testPassword(), '/auth/password-reset/confirm'), 400);
  await expect(alertMessage(page, 'The link is invalid or expired.')).toBeVisible();
  await button(page, 'Back to Sign In').click();
  assert.equal(await signIn(page, email, oldPassword), 401);
  assert.equal(await signIn(page, email, newPassword), 200);
  await expect(heading(page, 'Featured Animals')).toBeVisible();
  console.log('Verified one password reset message delivered by local Mailpit and its link consumed once.');
});

live('Administrator provisioning, Mailpit activation and resend, Staff and Manager access controls', async ({ origin, newPage }) => {
  const adminPage = await newPage();
  await goto(adminPage, '/login');
  assert.equal(await signIn(adminPage, administrator.email, administrator.password), 200);
  await expect(heading(adminPage, 'Dashboard')).toBeVisible();
  await button(adminPage, 'User Management').click();
  await expect(heading(adminPage, 'User Management')).toBeVisible();
  assert.equal(await apiStatus(adminPage, '/staff/users'), 200);

  const staffEmail = testAddress('staff');
  const staffCard = await addEmployee(adminPage, 'Staff', staffEmail);
  const first = await readMailLink({ email: staffEmail, subject: activationSubject, origin, path: '/activate-account' });
  await staffCard.getByRole('button', { name: 'Resend Activation' }).click();
  await expect(statusMessage(adminPage, 'Activation email sent.')).toBeVisible();
  const next = await readMailLink({ email: staffEmail, subject: activationSubject, origin, path: '/activate-account', excludeId: first.id });
  assert.ok(first.link !== next.link, 'Resend must issue a distinct link.');
  const staffPage = await newPage();
  const staffPassword = testPassword();
  assert.equal(await confirmLink(staffPage, first.link, staffPassword, '/auth/activation/confirm'), 400);
  await expect(alertMessage(staffPage, 'The link is invalid or expired.')).toBeVisible();
  assert.equal(await confirmLink(staffPage, next.link, staffPassword, '/auth/activation/confirm'), 200);
  await expect(statusMessage(staffPage, 'Your account is active.')).toBeVisible();
  await button(staffPage, 'Back to Sign In').click();
  assert.equal(await signIn(staffPage, staffEmail, staffPassword), 200);
  await expect(button(staffPage, 'Animal Management')).toBeVisible();
  await expect(button(staffPage, 'Staff Schedule')).toHaveCount(0);
  await expect(button(staffPage, 'User Management')).toHaveCount(0);
  assert.equal(await apiStatus(staffPage, '/staff/users'), 403);
  await goto(staffPage, '/admin-staff-schedule');
  await expect(heading(staffPage, 'Access denied')).toBeVisible();
  await goto(staffPage, '/admin-users');
  await expect(heading(staffPage, 'Access denied')).toBeVisible();

  const managerEmail = testAddress('manager');
  await addEmployee(adminPage, 'Manager', managerEmail);
  const manager = await readMailLink({ email: managerEmail, subject: activationSubject, origin, path: '/activate-account' });
  const managerPage = await newPage();
  const managerPassword = testPassword();
  assert.equal(await confirmLink(managerPage, manager.link, managerPassword, '/auth/activation/confirm'), 200);
  await button(managerPage, 'Back to Sign In').click();
  assert.equal(await signIn(managerPage, managerEmail, managerPassword), 200);
  await expect(button(managerPage, 'Animal Management')).toBeVisible();
  await expect(button(managerPage, 'User Management')).toHaveCount(0);
  await button(managerPage, 'Staff Schedule').click();
  await expect(heading(managerPage, 'Staff Schedule')).toBeVisible();
  assert.equal(await apiStatus(managerPage, '/staff/users'), 403);
  await goto(managerPage, '/admin-users');
  await expect(heading(managerPage, 'Access denied')).toBeVisible();
  await adminPage.reload({ waitUntil: 'domcontentloaded' });
  for (const email of [staffEmail, managerEmail]) {
    await expect(adminPage.locator('.user-card').filter({ hasText: email }).getByText('Active', { exact: true })).toBeVisible();
  }
  console.log('Verified three activation messages delivered by local Mailpit, including the replacement that invalidated the original.');
});

live('stopped test API surfaces service failures and restores the session when retried', async ({ newPage, stopApi, restartApi }) => {
  const page = await newPage();
  await goto(page, '/login');
  assert.equal(await signIn(page, administrator.email, administrator.password), 200);
  await button(page, 'My Account').click();
  await expect(heading(page, 'My Account')).toBeVisible();
  await stopApi();
  await button(page, 'Log Out').click();
  await expect(alertMessage(page, 'The account service is unavailable.')).toBeVisible();
  await expect(heading(page, 'My Account')).toBeVisible();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(alertMessage(page, 'The account service is unavailable.')).toBeVisible();
  await expect(heading(page, 'Welcome Back!')).toBeVisible();
  await restartApi();
  await button(page, 'Retry session check').click();
  await expect(heading(page, 'My Account')).toBeVisible();
  assert.equal(await apiStatus(page, '/me'), 200);
});
