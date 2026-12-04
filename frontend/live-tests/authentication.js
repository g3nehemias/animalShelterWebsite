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
    const { fingerprints, administratorCount, accountCount, buddyCount } = cleanup[2].value;
    const changes = [...new Set([...baseline.fingerprints.keys(), ...fingerprints.keys()])]
      .filter((name) => baseline.fingerprints.get(name) !== fingerprints.get(name));
    if (changes.length || administratorCount !== baseline.administratorCount
        || accountCount !== baseline.accountCount || buddyCount !== baseline.buddyCount) {
      failures.push(new Error(`Primary read-only snapshots differed for: ${changes.join(', ') || 'account or Buddy count'}.`));
    } else {
      console.log(`Primary before/after fingerprints match for all ${fingerprints.size} public tables and sequences (${accountCount} accounts, ${administratorCount} Administrator, ${buddyCount} Buddy records).`);
    }
  }
  if (failures.length) throw new AggregateError(failures, 'Live suite cleanup or isolation verification failed.');
});

function live(name, run) {
  test(name, async () => {
    try {
      await withLiveServers(isolated, database, async (servers) => {
        const contexts = [];
        const newPage = async (options = {}) => {
          const context = await browser.newContext({ baseURL: servers.origin, ...options });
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

live('volunteer enrollment, publication, assignment and cancellation persist through the real frontend', async ({ newPage }) => {
  const publicPage = await newPage({ timezoneId: 'America/Los_Angeles' });
  const adopter = await newPage({ timezoneId: 'America/New_York' });
  const admin = await newPage({ timezoneId: 'America/Los_Angeles' });
  const title = 'Live Volunteer Overnight Care';
  const email = testAddress('volunteer-workflow');
  const password = testPassword();
  const me = '/me/volunteer-applications';
  const applications = '/staff/volunteer-applications';
  const opportunities = '/staff/volunteer-opportunities';
  const assignments = '/staff/volunteer-assignments';
  await goto(publicPage, '/volunteer');
  await expect(heading(publicPage, 'Volunteer')).toBeVisible();
  await expect(publicPage.getByText('There are no open shifts right now.')).toBeVisible();
  await register(adopter, email, password);
  assert.equal(await signIn(adopter, email, password), 200);
  await button(adopter, 'Volunteer').click();
  await button(adopter, 'Volunteer Application').click();
  await expect(adopter.getByLabel('Email', { exact: true })).toHaveValue(email);
  await adopter.getByLabel('Availability').fill('Evenings');
  await adopter.getByLabel('Areas of interest').fill('Animal care');
  await adopter.getByLabel('Reason for volunteering').fill('Support shelter operations');
  await adopter.getByRole('checkbox').check();
  assert.equal(await withResponse(adopter, 'POST', me, () => button(adopter, 'Submit Volunteer Application').click()), 201);
  await expect(adopter.getByText('Pending', { exact: true })).toBeVisible();
  assert.equal(await apiStatus(adopter, applications), 403);
  const enrollment = await database.client.volunteerApplication.findFirstOrThrow({ where: { applicantEmail: email } });

  await goto(admin, '/login');
  assert.equal(await signIn(admin, administrator.email, administrator.password), 200);
  await button(admin, 'Volunteer Management').click();
  await button(admin, 'Approve').click();
  assert.equal(await withResponse(admin, 'POST', `${applications}/${enrollment.id}/approve`,
    () => button(admin, 'Confirm Approve').click()), 200);
  await adopter.reload({ waitUntil: 'domcontentloaded' });
  await expect(adopter.getByText('Approved', { exact: true })).toBeVisible();

  await button(admin, 'Opportunities').click();
  for (const [name, value] of Object.entries({
    Title: title, Location: 'Main Shelter', Description: 'Support overnight animal care',
    Duties: 'Prepare food and tidy supplies', 'Shift start (Central Time)': `${futureDate(2)}T18:00`,
    'Shift end (Central Time)': `${futureDate(3)}T04:00`, Capacity: '1'
  })) await admin.getByLabel(name, { exact: true }).fill(value);
  assert.equal(await withResponse(admin, 'POST', opportunities, () => button(admin, 'Create Draft').click()), 201);
  const opportunityCard = admin.getByRole('article').filter({ has: heading(admin, title) });
  await expect(opportunityCard.getByText('Draft', { exact: true })).toBeVisible();
  await publicPage.reload({ waitUntil: 'domcontentloaded' });
  await expect(publicPage.getByText('There are no open shifts right now.')).toBeVisible();
  const shift = await database.client.volunteerOpportunity.findFirstOrThrow({ where: { title } });
  await button(admin, 'Publish').click();
  assert.equal(await withResponse(admin, 'POST', `${opportunities}/${shift.id}/publish`, () => button(admin, 'Confirm Publish').click()), 200);
  await publicPage.reload({ waitUntil: 'domcontentloaded' });
  await expect(heading(publicPage, title)).toBeVisible();
  await expect(publicPage.locator('time').first()).toContainText(/6:00:00 PM C[DS]T/);

  await button(admin, 'Assignments').click();
  await admin.getByLabel('Approved volunteer').selectOption(String(enrollment.userId));
  await admin.getByLabel('Published shift').selectOption(String(shift.id));
  assert.equal(await withResponse(admin, 'POST', assignments, () => button(admin, 'Schedule Assignment').click()), 201);
  await expect(opportunityCard.getByText('Scheduled', { exact: true })).toBeVisible();
  await publicPage.reload({ waitUntil: 'domcontentloaded' });
  await expect(publicPage.getByText('There are no open shifts right now.')).toBeVisible();
  await button(adopter, 'My Volunteer Schedule').click();
  await expect(heading(adopter, title)).toBeVisible();
  await expect(adopter.locator('time').first()).toContainText(/6:00:00 PM C[DS]T/);
  const scheduled = await database.client.volunteerAssignment.findFirstOrThrow({ where: { opportunityId: shift.id } });
  await button(adopter, 'Cancel Assignment').click();
  await adopter.getByLabel('Cancellation reason').fill('Schedule conflict');
  assert.equal(await withResponse(adopter, 'POST', `/me/volunteer-assignments/${scheduled.id}/cancel`,
    () => button(adopter, 'Confirm Cancel Assignment').click()), 200);
  await expect(adopter.getByRole('article').getByText('Cancelled', { exact: true })).toBeVisible();
  await publicPage.reload({ waitUntil: 'domcontentloaded' });
  await expect(heading(publicPage, title)).toBeVisible();

  await admin.reload({ waitUntil: 'domcontentloaded' });
  await button(admin, 'Assignments').click();
  await admin.getByLabel('Approved volunteer').selectOption(String(enrollment.userId));
  await admin.getByLabel('Published shift').selectOption(String(shift.id));
  assert.equal(await withResponse(admin, 'POST', assignments, () => button(admin, 'Schedule Assignment').click()), 201);
  await mainButton(admin, 'Applications').click();
  await button(admin, 'Revoke Enrollment').click();
  await admin.getByLabel('Revocation reason').fill('Enrollment ended');
  assert.equal(await withResponse(admin, 'POST', `${applications}/${enrollment.id}/revoke`,
    () => button(admin, 'Confirm Revoke Enrollment').click()), 200);
  await adopter.reload({ waitUntil: 'domcontentloaded' });
  await expect(adopter.getByRole('article').getByText('Cancelled', { exact: true })).toHaveCount(2);
  await expect(adopter.getByText('Volunteer enrollment revoked.')).toBeVisible();
  await button(adopter, 'Volunteer').click();
  await button(adopter, 'Volunteer Application').click();
  const revoked = await database.client.volunteerApplication.findUniqueOrThrow({ where: { id: enrollment.id } });
  const eligibility = statusMessage(adopter, 'You can reapply 30 days after');
  await expect(eligibility.locator('time')).toHaveAttribute('datetime',
    new Date(+revoked.revokedAt + 30 * 24 * 60 * 60 * 1000).toISOString());
  await expect(eligibility).toContainText(/C[DS]T/);
  await expect(button(adopter, 'Submit Volunteer Application')).toHaveCount(0);
});

const heading = (page, name) => page.getByRole('heading', { name, exact: true });
const button = (page, name) => page.getByRole('button', { name, exact: true });
const mainButton = (page, name) => button(page.getByRole('main'), name);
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

async function applyForAnimal(page, animal) {
  await goto(page, `/animals/${animal.id}`);
  await button(page, 'Apply to Adopt').click();
  for (const [name, value] of Object.entries({ address: '1 Test Street', city: 'Springfield', state: 'MO', zipCode: '65801' })) {
    await page.locator(`[name="${name}"]`).fill(value);
  }
  await page.locator('[name="housingType"]').selectOption('House');
  await page.locator('[name="ownOrRent"]').selectOption('Own');
  await page.locator('[name="hasPets"]').selectOption('No');
  await page.getByLabel('Tell us about your previous experience with pets.').fill('Previously adopted a dog.');
  await page.getByLabel('Why would you like to adopt this animal?').fill('Offer a permanent home.');
  await page.getByRole('checkbox').check();
  assert.equal(await withResponse(page, 'POST', '/me/applications', () => button(page, 'Submit Application').click()), 201);
  await expect(heading(page, animal.name)).toBeVisible();
  return database.client.adoptionApplication.findFirstOrThrow({ where: { animalId: animal.id }, orderBy: { id: 'desc' } });
}

function futureDate(days = 2) {
  return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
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

live('PA2-8 accepts both public inquiry types and restricts the persisted inbox to employees', async ({ origin, newPage }) => {
  const animal = await database.client.animal.create({ data: {
    name: 'Inquiry Fixture', species: 'Cat', age: 24, gender: 'Unknown', adoptionStatus: 'Available',
    admissionDate: new Date('2026-11-29')
  } });
  const guest = await newPage({ viewport: { width: 390, height: 844 } });
  await goto(guest, '/home');
  await button(guest, 'Contact').click();
  await expect(heading(guest, 'Contact the Shelter')).toBeVisible();
  await expect(heading(guest, 'Demonstration contact information')).toBeVisible();
  await expect(guest.getByRole('link', { name: '(417) 555-0100' })).toHaveAttribute('href', 'tel:+14175550100');
  await expect(guest.getByRole('link', { name: 'shelter@example.invalid' })).toHaveAttribute('href', 'mailto:shelter@example.invalid');
  assert.equal(await guest.evaluate(() => document.documentElement.scrollWidth), 390);

  const sender = { name: 'Inquiry Visitor', email: testAddress('inquiry-sender') };
  async function submit(message) {
    const name = guest.getByLabel('Your name');
    await name.focus();
    await guest.keyboard.type(sender.name);
    await guest.keyboard.press('Tab');
    await expect(guest.getByLabel('Email address')).toBeFocused();
    await guest.getByLabel('Email address').fill(sender.email);
    await guest.getByLabel('Message').fill(message);
    assert.equal(await withResponse(guest, 'POST', '/inquiries', () => button(guest, 'Send inquiry').click()), 201);
    await expect(statusMessage(guest, 'Your inquiry was submitted.')).toBeVisible();
  }
  assert.equal(await apiStatus(guest, '/staff/inquiries'), 401);
  const denied = await guest.request.post('/api/v1/inquiries', {
    headers: { Origin: origin }, data: { ...sender, message: 'Missing CSRF' }
  });
  assert.equal(denied.status(), 403);
  assert.equal((await denied.json()).error.code, 'CSRF_INVALID');
  await submit('Can I visit the shelter?');
  await goto(guest, `/animals/${animal.id}`);
  await button(guest, `Ask about ${animal.name}`).click();
  await expect(guest).toHaveURL(`/animals/${animal.id}/contact`);
  await guest.reload({ waitUntil: 'domcontentloaded' });
  await expect(heading(guest, `Ask about ${animal.name}`)).toBeVisible();
  await submit('Is this animal available to meet?');
  assert.deepEqual(await database.client.contactInquiry.findMany({
    where: { email: sender.email }, orderBy: { id: 'asc' }, select: { animalId: true, message: true }
  }), [
    { animalId: null, message: 'Can I visit the shelter?' },
    { animalId: animal.id, message: 'Is this animal available to meet?' }
  ]);

  const adopter = await newPage();
  const email = testAddress('inquiry-adopter');
  const password = testPassword();
  await register(adopter, email, password);
  assert.equal(await signIn(adopter, email, password), 200);
  assert.equal(await apiStatus(adopter, '/staff/inquiries'), 403);
  await goto(adopter, '/admin-inquiries');
  await expect(heading(adopter, 'Access denied')).toBeVisible();

  const admin = await newPage();
  await goto(admin, '/login');
  assert.equal(await signIn(admin, administrator.email, administrator.password), 200);
  await button(admin, 'Inquiries').click();
  await expect(heading(admin, 'Shelter Inquiries')).toBeVisible();
  await expect(heading(admin, 'General inquiry')).toBeVisible();
  await expect(heading(admin, `About ${animal.name}`)).toBeVisible();
  await expect(admin.getByText('Is this animal available to meet?', { exact: true })).toBeVisible();
  const listing = await admin.request.get('/api/v1/staff/inquiries?limit=1');
  assert.equal(listing.status(), 200);
  assert.equal(listing.headers()['cache-control'], 'no-store');
  const { data } = await listing.json();
  assert.equal(data.total, 2);
  assert.equal(data.items.length, 1);
  assert.equal(data.items[0].animal.id, animal.id);

  await database.client.animal.update({ where: { id: animal.id },
    data: { archivedAt: new Date(), archiveReason: 'Inquiry retention test' } });
  const csrf = (await (await guest.request.get('/api/v1/auth/csrf')).json()).data.csrfToken;
  for (const [body, code] of [
    [{ ...sender, message: '   ' }, 400],
    [{ ...sender, animalId: animal.id, message: 'Archived animal request' }, 404]
  ]) {
    const response = await guest.request.post('/api/v1/inquiries', {
      headers: { Origin: origin, 'X-CSRF-Token': csrf }, data: body
    });
    assert.equal(response.status(), code);
  }
  const headers = { Origin: origin, 'X-CSRF-Token': csrf };
  for (let attempt = 0; attempt < 4; attempt += 1) {
    assert.equal((await guest.request.post('/api/v1/inquiries', {
      headers, data: { ...sender, message: '   ' }
    })).status(), 400);
  }
  assert.equal((await guest.request.post('/api/v1/inquiries', {
    headers, data: { ...sender, message: 'Over the rate limit' }
  })).status(), 429);
  assert.equal(await database.client.contactInquiry.count({ where: { email: sender.email } }), 2);
});

live('Adopter registration, login, session refresh, persisted profile, logout and protected routes', async ({ newPage }) => {
  const page = await newPage();
  const email = testAddress('adopter');
  const password = testPassword();
  await goto(page, '/account');
  await expect(heading(page, 'Sign In')).toBeVisible();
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
  await expect(heading(page, 'Sign In')).toBeVisible();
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
  await expect(heading(existingSession, 'Sign In')).toBeVisible();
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
  await expect(heading(page, 'Sign In')).toBeVisible();
  await restartApi();
  await button(page, 'Retry session check').click();
  await expect(heading(page, 'My Account')).toBeVisible();
  assert.equal(await apiStatus(page, '/me'), 200);
});

live('staff catalog writes, anonymous search, persistent adopter favorites and archive visibility', async ({ newPage }) => {
  const staff = await newPage();
  await goto(staff, '/login');
  assert.equal(await signIn(staff, administrator.email, administrator.password), 200);
  await button(staff, 'Animal Management').click();
  await button(staff, '+ Add New Animal').click();
  await staff.getByLabel('Animal Name').fill('Juniper');
  await staff.getByLabel('Breed', { exact: true }).fill('Collie');
  await staff.getByLabel('Age (months)').fill('18');
  await staff.getByLabel('Gender').selectOption('Female');
  await staff.getByLabel('Size').selectOption('Medium');
  await staff.getByLabel('Admission date').fill('2026-11-29');
  await staff.getByLabel('Public description').fill('Friendly and curious.');
  assert.equal(await withResponse(staff, 'POST', '/staff/animals', () => button(staff, 'Add Animal').click()), 201);
  const id = (await database.client.animal.findFirstOrThrow({ where: { name: 'Juniper' }, select: { id: true } })).id;
  await expect(heading(staff, 'Juniper')).toBeVisible();
  await staff.locator('.admin-animal-card').filter({ has: heading(staff, 'Juniper') }).getByRole('button', { name: 'View Profile' }).click();
  await expect(heading(staff, 'Juniper')).toBeVisible();
  await button(staff, 'Edit Animal').click();
  await staff.getByLabel('Public description').fill('Updated catalog description.');
  assert.equal(await withResponse(staff, 'PATCH', `/staff/animals/${id}`, () => button(staff, 'Save Changes').click()), 200);
  await expect(staff.getByText('Updated catalog description.')).toBeVisible();

  const guest = await newPage();
  await goto(guest, '/animals');
  await guest.getByRole('searchbox', { name: 'Search animals' }).fill('collie');
  await guest.getByRole('searchbox', { name: 'Species', exact: true }).fill('Dog');
  await guest.getByLabel('Size', { exact: true }).selectOption('Medium');
  await expect(heading(guest, 'Juniper')).toBeVisible();
  await button(guest, 'View Details').click();
  await expect(guest.getByText('Updated catalog description.')).toBeVisible();
  assert.equal(await apiStatus(guest, '/me/favorites'), 401);

  const adopter = await newPage();
  const email = testAddress('catalog-adopter');
  const password = testPassword();
  await register(adopter, email, password);
  assert.equal(await signIn(adopter, email, password), 200);
  await goto(adopter, `/animals/${id}`);
  await button(adopter, 'Apply to Adopt').click();
  await button(adopter, 'Cancel').click();
  await expect(heading(adopter, 'Juniper')).toBeVisible();
  assert.equal(await withResponse(adopter, 'PUT', `/me/favorites/${id}`, () => button(adopter, 'Save Favorite').click()), 200);
  await expect(button(adopter, 'Remove Favorite')).toBeVisible();
  await button(adopter, 'Account').click();
  await button(adopter, 'Log Out').click();
  await expect(heading(adopter, 'Sign In')).toBeVisible();
  assert.equal(await signIn(adopter, email, password), 200);
  await button(adopter, 'Favorites').click();
  await adopter.reload({ waitUntil: 'domcontentloaded' });
  await expect(heading(adopter, 'Juniper')).toBeVisible();
  await button(adopter, 'View Details').click();
  assert.equal(await withResponse(adopter, 'DELETE', `/me/favorites/${id}`, () => button(adopter, 'Remove Favorite').click()), 200);
  await button(adopter, 'Favorites').click();
  await expect(adopter.getByText('No saved animals')).toBeVisible();

  await button(staff, 'Archive Animal').click();
  await staff.getByLabel('Archive reason').fill('Transferred to a partner shelter');
  assert.equal(await withResponse(staff, 'POST', `/staff/animals/${id}/archive`, () => button(staff, 'Confirm Archive').click()), 200);
  await expect(heading(staff, 'Shelter Animals')).toBeVisible();
  await goto(guest, `/animals/${id}`);
  await expect(alertMessage(guest, 'Animal not found.')).toBeVisible();
  await button(staff, 'View Archived Animals').click();
  await expect(heading(staff, 'Juniper')).toBeVisible();
  await button(staff, 'Dashboard').click();
  await expect(staff.locator('.admin-stat-card').filter({ has: heading(staff, 'Total Animals') }).getByText('0', { exact: true })).toBeVisible();
  await expect(staff.locator('.admin-stat-card').filter({ has: heading(staff, 'Pending Applications') }).getByText('0', { exact: true })).toBeVisible();
});

live('medical entry, public summaries, and stale edits use the real API and protect private data', async ({ origin, newPage }) => {
  const animal = await database.client.animal.create({ data: {
    name: 'Phase Six Maple', species: 'Cat', age: 24, gender: 'Female',
    admissionDate: new Date('2026-11-29'), adoptionStatus: 'Available'
  } });
  const guest = await newPage();
  const editor = await newPage({ timezoneId: 'America/Los_Angeles' });
  const colleague = await newPage();
  const records = `/staff/animals/${animal.id}/medical-records`;
  const staffSummary = `/staff/animals/${animal.id}/health-summary`;
  const publicSummary = `/animals/${animal.id}/health-summary`;
  await goto(guest, `/animals/${animal.id}`);
  const publicCare = guest.locator('.animal-care');
  await expect(publicCare.getByText('Unknown', { exact: true })).toHaveCount(2);
  await expect(publicCare.getByText('Not recorded', { exact: true })).toHaveCount(4);
  for (const path of [records, staffSummary, '/staff/medical-records', '/staff/medical-records/veterinarians']) {
    assert.equal(await apiStatus(guest, path), 401);
  }

  await goto(editor, '/login');
  assert.equal(await signIn(editor, administrator.email, administrator.password), 200);
  const openAnimal = async (page) => {
    await goto(page, '/admin-animals');
    await page.getByRole('textbox', { name: 'Search shelter animals' }).fill(animal.name);
    await page.locator('.admin-animal-card').filter({ has: heading(page, animal.name) }).getByRole('button', { name: 'View Profile' }).click();
  };
  await openAnimal(editor);
  await mainButton(editor, 'Medical Records').click();
  await expect(editor.getByText('No medical records have been added for this animal.')).toBeVisible();
  await button(editor, '+ Add Record').click();
  await expect(editor.getByText(/No eligible veterinarians are available/)).toBeVisible();
  await expect(button(editor, 'Save Medical Record')).toBeDisabled();

  await goto(editor, '/admin-users');
  const vetEmail = testAddress('medical-vet');
  await addEmployee(editor, 'Staff', vetEmail);
  const activation = await readMailLink({ email: vetEmail, subject: activationSubject, origin, path: '/activate-account' });
  const vetPage = await newPage();
  const vetPassword = testPassword();
  assert.equal(await confirmLink(vetPage, activation.link, vetPassword, '/auth/activation/confirm'), 200);
  const vetUser = await database.client.user.findUniqueOrThrow({ where: { email: vetEmail }, include: { staff: true } });
  const vetCard = editor.locator('.user-card').filter({ hasText: vetEmail });
  await vetCard.getByRole('button', { name: 'Edit', exact: true }).click();
  await editor.getByLabel('Veterinarian', { exact: true }).check();
  assert.equal(await withResponse(editor, 'PATCH', `/staff/users/${vetUser.id}`, () => button(editor, 'Save Changes').click()), 200);
  const employee = await database.client.staff.findFirstOrThrow({ where: { user: { email: administrator.email } } });
  assert.equal(employee.isVeterinarian, false);

  await openAnimal(editor);
  await mainButton(editor, 'Medical Records').click();
  await button(editor, '+ Add Record').click();
  await editor.getByLabel('Veterinarian', { exact: true }).selectOption(String(vetUser.staff.id));
  await editor.getByLabel('Record type', { exact: true }).selectOption('Medication');
  await editor.getByLabel('Examination date (Central Time)').fill('2026-11-29');
  await editor.getByLabel('Medication details').fill('Private medication instructions');
  assert.equal(await withResponse(editor, 'POST', records, () => button(editor, 'Save Medical Record').click()), 201);
  await expect(editor.getByText('Private medication instructions')).toBeVisible();
  await editor.reload({ waitUntil: 'domcontentloaded' });
  await mainButton(editor, 'Medical Records').click();
  await expect(editor.getByText('Private medication instructions')).toBeVisible();
  await goto(editor, '/admin-medical-records');
  await editor.getByLabel('Search by animal name').fill(animal.name);
  await editor.getByLabel('Record type filter').selectOption('Medication');
  await button(editor, 'Apply filters').click();
  await expect(editor.locator('.medical-record-card')).toHaveCount(1);
  await expect(editor.locator('.medical-record-card').getByRole('heading', { name: animal.name })).toBeVisible();

  await openAnimal(editor);
  await goto(colleague, '/login');
  assert.equal(await signIn(colleague, administrator.email, administrator.password), 200);
  await openAnimal(colleague);
  await button(editor, 'Edit Health Summary').click();
  await editor.getByLabel('General health summary').fill('Stale draft');
  await button(colleague, 'Edit Health Summary').click();
  await colleague.getByLabel('Vaccination status').selectOption('UpToDate');
  await colleague.getByLabel('Spay/neuter status').selectOption('Spayed');
  for (const [label, value] of Object.entries({
    'General health summary': 'Doing well in foster care', 'Dietary requirements': 'Measured meals',
    'Behavioral summary': 'Calm with familiar people', 'Special care requirements': 'Quiet room'
  })) await colleague.getByLabel(label).fill(value);
  assert.equal(await withResponse(colleague, 'PATCH', staffSummary, () => button(colleague, 'Save Health Summary').click()), 200);
  assert.equal(await withResponse(editor, 'PATCH', staffSummary, () => button(editor, 'Save Health Summary').click()), 409);
  await expect(alertMessage(editor, 'Your changes were discarded')).toBeVisible();
  await expect(editor.getByText('Doing well in foster care')).toBeVisible();
  await expect(button(editor, 'Save Health Summary')).toHaveCount(0);

  await guest.reload({ waitUntil: 'domcontentloaded' });
  for (const text of ['Up to date', 'Spayed', 'Doing well in foster care', 'Measured meals', 'Calm with familiar people', 'Quiet room']) {
    await expect(publicCare.getByText(text, { exact: true })).toBeVisible();
  }
  await expect(guest.locator('body')).not.toContainText('Private medication instructions');
  const response = await guest.request.get(`/api/v1${publicSummary}`);
  assert.equal(response.status(), 200);
  const { data } = await response.json();
  assert.deepEqual(Object.keys(data), ['summary']);
  assert.deepEqual(Object.keys(data.summary).sort(), [
    'behavioralSummary', 'dietaryRequirements', 'generalHealthSummary', 'spayNeuterStatus', 'specialCareRequirements', 'vaccinationStatus'
  ]);

  const nav = editor.getByRole('navigation', { name: 'Internal navigation' });
  await button(nav, 'Medical Records').click();
  await expect(button(nav, 'Volunteer Management')).toBeVisible();
  await button(nav, 'My Account').click();
  await expect(heading(editor, 'My Account')).toBeVisible();
  await button(nav, 'Medical Records').click();
  await expect(button(nav, 'Medical Records')).toHaveAttribute('aria-current', 'page');
  assert.equal(await withResponse(editor, 'POST', '/auth/logout', () => button(editor, 'Log Out').click()), 200);
  await expect(heading(editor, 'Sign In')).toBeVisible();
  assert.equal(await apiStatus(editor, records), 401);
});

live('medical and appointment history resolve late-page animals after archive while new selections stay active-only', async ({ newPage }) => {
  const seed = { species: 'Dog', age: 20, gender: 'Unknown', admissionDate: new Date('2026-11-29'), adoptionStatus: 'Available' };
  await database.client.animal.createMany({
    data: Array.from({ length: 100 }, (_, index) => ({ ...seed, name: `Lookup fixture ${index + 1}` }))
  });
  const historical = await database.client.animal.create({ data: { ...seed, name: 'Clover History' } });
  const active = await database.client.animal.create({ data: { ...seed, name: 'Clover Active' } });
  assert.ok(await database.client.animal.count({ where: { id: { lt: historical.id }, archivedAt: null } }) >= 100);
  const employee = await database.client.user.findUniqueOrThrow({ where: { email: administrator.email }, select: { id: true } });
  const assignment = await database.client.staff.update({ where: { userId: employee.id }, data: { isVeterinarian: true } });
  const adopter = await newPage();
  const email = testAddress('appointment-history');
  const password = testPassword();
  await register(adopter, email, password);
  assert.equal(await signIn(adopter, email, password), 200);
  const application = await applyForAnimal(adopter, historical);

  const staff = await newPage();
  await goto(staff, '/login');
  assert.equal(await signIn(staff, administrator.email, administrator.password), 200);
  const picker = staff.getByRole('combobox', { name: 'Animal', exact: true });
  await button(staff, 'Medical Records').click();
  await button(staff, 'Add Medical Record').click();
  await picker.selectOption(String(historical.id));
  await staff.getByLabel('Veterinarian', { exact: true }).selectOption(String(assignment.id));
  await staff.getByLabel('Examination date (Central Time)').fill('2026-11-29');
  await staff.getByLabel('Treatment details').fill('Routine checkup');
  assert.equal(await withResponse(staff, 'POST', `/staff/animals/${historical.id}/medical-records`,
    () => button(staff, 'Save Medical Record').click()), 201);
  await expect(staff.locator('.medical-record-card').getByRole('heading', { name: historical.name, exact: true })).toBeVisible();

  await button(staff, 'Appointments').click();
  await button(staff, '+ Schedule Appointment').click();
  await picker.selectOption(String(historical.id));
  await staff.getByRole('combobox', { name: 'Application', exact: true }).selectOption(String(application.id));
  await staff.getByRole('combobox', { name: 'Assigned employee' }).selectOption(String(assignment.id));
  await staff.locator('.appointment-form input[name="date"]').fill(futureDate());
  await staff.locator('.appointment-form input[name="time"]').fill('10:00');
  assert.equal(await withResponse(staff, 'POST', '/staff/adoption-appointments', () => button(staff, 'Save Appointment').click()), 201);
  await expect(staff.locator('.appointment-card').getByRole('heading', { name: historical.name, exact: true })).toBeVisible();

  await button(staff, 'Animal Management').click();
  const search = staff.getByRole('textbox', { name: 'Search shelter animals' });
  await search.fill(historical.name);
  const card = staff.locator('.admin-animal-card').filter({ has: heading(staff, historical.name) });
  await card.getByRole('button', { name: 'Archive', exact: true }).click();
  await card.getByLabel('Archive reason').fill('Historical reference test');
  assert.equal(await withResponse(staff, 'POST', `/staff/animals/${historical.id}/archive`,
    () => card.getByRole('button', { name: 'Confirm Archive', exact: true }).click()), 200);

  for (const [navigation, formButton, record] of [
    ['Medical Records', 'Add Medical Record', '.medical-record-card'],
    ['Appointments', '+ Schedule Appointment', '.appointment-card']
  ]) {
    await button(staff, navigation).click();
    await expect(staff.locator(record).getByRole('heading', { name: historical.name, exact: true })).toBeVisible();
    await button(staff, formButton).click();
    await expect(picker.locator(`option[value="${active.id}"]`)).toHaveText(`${active.name} - Dog`);
    await expect(picker.locator(`option[value="${historical.id}"]`)).toHaveCount(0);
  }

  await button(staff, 'Animal Management').click();
  await button(staff, 'View Archived Animals').click();
  await search.fill(historical.name);
  await card.getByRole('button', { name: 'View Profile' }).click();
  await mainButton(staff, 'Medical Records').click();
  await expect(staff.getByText('Routine checkup')).toBeVisible();
  await expect(button(staff, '+ Add Record')).toHaveCount(0);
  await mainButton(staff, 'Appointments').click();
  await expect(staff.locator('.appointment-card').getByText('Live Adopter')).toBeVisible();
  await expect(button(staff, '+ Add Appointment')).toHaveCount(0);

  const guest = await newPage();
  await goto(guest, '/animals');
  await guest.getByRole('searchbox', { name: 'Search animals' }).fill(historical.name);
  await expect(guest.getByText('No animals match your search')).toBeVisible();
  assert.equal(await apiStatus(guest, '/staff/animals?limit=100&page=2'), 401);
  assert.equal(await apiStatus(guest, `/animals/${historical.id}`), 404);
  assert.equal(await apiStatus(guest, `/animals/${historical.id}/health-summary`), 404);
  assert.equal(await apiStatus(adopter, `/staff/animals/${historical.id}/medical-records`), 403);
});

live('adopter submission, employee approval, appointments and completed history survive reload and archiving', async ({ newPage }) => {
  const animal = await database.client.animal.create({ data: {
    name: 'Phase Four Cedar', species: 'Dog', age: 24, gender: 'Unknown',
    admissionDate: new Date('2026-11-29'), adoptionStatus: 'Available'
  } });
  const adopter = await newPage();
  const email = testAddress('adoption-workflow');
  const password = testPassword();
  await register(adopter, email, password);
  assert.equal(await signIn(adopter, email, password), 200);
  const application = await applyForAnimal(adopter, animal);
  await expect(adopter.locator('.application-card').filter({ has: heading(adopter, animal.name) }).getByText('Pending', { exact: true })).toBeVisible();
  assert.equal(await apiStatus(adopter, '/staff/applications'), 403);

  const staff = await newPage();
  await goto(staff, '/login');
  assert.equal(await signIn(staff, administrator.email, administrator.password), 200);
  await button(staff, 'Applications').click();
  await staff.getByRole('textbox', { name: 'Search applications' }).fill(animal.name);
  await button(staff, 'Approve').click();
  assert.equal(await withResponse(staff, 'POST', `/staff/applications/${application.id}/approve`,
    () => button(staff, 'Confirm Approve').click()), 200);
  await staff.getByRole('combobox', { name: 'Application status' }).selectOption('Approved');
  const card = staff.locator('.admin-application-card').filter({ has: heading(staff, animal.name) });
  await expect(card.getByText('Approved', { exact: true })).toBeVisible();
  await adopter.reload({ waitUntil: 'domcontentloaded' });
  const owned = adopter.locator('.application-card').filter({ has: heading(adopter, animal.name) });
  await expect(owned.getByText('Approved', { exact: true })).toBeVisible();

  await button(staff, 'Animal Management').click();
  await staff.getByRole('textbox', { name: 'Search shelter animals' }).fill(animal.name);
  await staff.locator('.admin-animal-card').filter({ has: heading(staff, animal.name) }).getByRole('button', { name: 'View Profile' }).click();
  await expect(staff.getByText('Reserved', { exact: true }).first()).toBeVisible();
  await mainButton(staff, 'Appointments').click();
  await button(staff, '+ Add Appointment').click();
  await staff.getByRole('combobox', { name: 'Application', exact: true }).selectOption(String(application.id));
  const assigned = staff.getByRole('combobox', { name: 'Assigned employee' });
  const employee = await database.client.staff.findFirstOrThrow({ where: { user: { email: administrator.email } } });
  await assigned.selectOption(String(employee.id));
  await staff.locator('.appointment-form').getByLabel('Date', { exact: true }).fill(futureDate());
  await staff.locator('.appointment-form').getByLabel('Time', { exact: true }).fill('10:00');
  assert.equal(await withResponse(staff, 'POST', '/staff/adoption-appointments', () => button(staff, 'Save Appointment').click()), 201);
  await adopter.reload({ waitUntil: 'domcontentloaded' });
  await expect(owned.getByText(/Meet and Greet · Scheduled/)).toBeVisible();
  const appointment = await database.client.adoptionAppointment.findFirstOrThrow({ where: { applicationId: application.id } });

  await button(staff, 'Reschedule').click();
  await staff.locator('.appointment-actions').getByLabel('Date', { exact: true }).fill(futureDate(3));
  await staff.locator('.appointment-actions').getByLabel('Time', { exact: true }).fill('11:00');
  assert.equal(await withResponse(staff, 'PATCH', `/staff/adoption-appointments/${appointment.id}`,
    () => button(staff, 'Save Changes').click()), 200);
  await button(staff, 'Complete Appointment').click();
  await staff.getByLabel('Outcome').fill('Successful visit');
  assert.equal(await withResponse(staff, 'PATCH', `/staff/adoption-appointments/${appointment.id}`,
    () => button(staff, 'Save Changes').click()), 200);
  await expect(staff.getByText('Successful visit')).toBeVisible();

  await mainButton(staff, 'Applications').click();
  await button(staff, 'Complete Adoption').click();
  assert.equal(await withResponse(staff, 'POST', `/staff/applications/${application.id}/complete`,
    () => button(staff, 'Confirm Complete Adoption').click()), 200);
  await button(staff, 'Adoption History').click();
  await expect(staff.getByText('Completed', { exact: true })).toBeVisible();
  await button(staff, 'Archive Animal').click();
  await staff.getByLabel('Archive reason').fill('Completed adoption');
  assert.equal(await withResponse(staff, 'POST', `/staff/animals/${animal.id}/archive`,
    () => button(staff, 'Confirm Archive').click()), 200);
  await adopter.reload({ waitUntil: 'domcontentloaded' });
  await expect(heading(adopter, animal.name)).toBeVisible();
  await expect(owned.locator('.application-card-status').getByText('Completed', { exact: true })).toBeVisible();
  assert.equal(await apiStatus(adopter, `/animals/${animal.id}`), 404);
});
