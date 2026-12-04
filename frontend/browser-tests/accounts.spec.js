import { expect, test } from '@playwright/test';

const password = 'a test-only passphrase';
const contact = { firstName: 'Jamie', lastName: 'Parker', email: 'jamie@example.invalid', phone: '555-123-4567' };
const catalog = [
  { id: 2, name: 'Luna', species: 'Cat', breed: 'Domestic Shorthair', age: 12, gender: 'Female', size: 'Small', adoptionStatus: 'Available' },
  { id: 3, name: 'Max', species: 'Dog', breed: 'German Shepherd', age: 36, gender: 'Male', size: 'Large', adoptionStatus: 'Available' }
];

function account(role = 'Adopter', overrides = {}) {
  return {
    ...contact, id: 1, fullName: 'Jamie Parker', role, accountStatus: 'Active',
    address: null, city: null, state: null, zipCode: null,
    staff: role === 'Adopter' ? null : { position: 'Shelter employee', employmentStatus: 'Active', isVeterinarian: false },
    ...overrides
  };
}

async function stubAccounts(page, { user = null, handlers = {} } = {}) {
  let csrf = '';
  let issued = 0;
  const calls = [];

  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const method = request.method();
    const { pathname, search } = new URL(request.url());
    const path = pathname.slice('/api/v1'.length) + search;
    const body = request.postDataJSON();
    calls.push({ method, path, body });
    const success = (data = {}, status = 200) => route.fulfill({ status, json: { success: true, data } });
    const fail = (status, code, message) => route.fulfill({ status, json: { success: false, error: { code, message } } });
    const unauthenticated = () => fail(401, 'AUTHENTICATION_REQUIRED', 'Sign in to continue.');

    if (path === '/auth/csrf' && method === 'GET') {
      csrf = `csrf-${++issued}`;
      return success({ csrfToken: csrf });
    }
    if (method !== 'GET') {
      expect(request.headers()['x-csrf-token']).toBeTruthy();
      if (request.headers()['x-csrf-token'] !== csrf) return fail(403, 'CSRF_INVALID', 'Invalid CSRF token.');
    }

    const handler = handlers[`${method} ${path}`];
    if (handler) return handler({ route, success, fail, body });
    if (method === 'GET' && pathname === '/api/v1/animals') return success({ items: catalog, total: catalog.length, page: 1, limit: 24 });
    if (method === 'GET' && /^\/animals\/\d+$/.test(path)) return success({ animal: catalog.find(({ id }) => path === `/animals/${id}`) });
    if (method === 'GET' && /^\/animals\/\d+\/health-summary$/.test(path)) return success({ summary: {} });
    if (method === 'GET' && /^\/me\/favorites\/\d+$/.test(path)) return success({ saved: false });
    if (method === 'GET' && path === '/staff/dashboard/animals') return success({ total: 2, available: 2, adopted: 0 });
    if (method === 'GET' && path === '/staff/dashboard/applications') {
      return success({ total: 0, pending: 0, approved: 0, rejected: 0, cancelled: 0, completed: 0 });
    }
    if (path === '/me' && method === 'GET') return user ? success({ user }) : unauthenticated();
    if (path === '/auth/session/activity' && method === 'POST') return user ? success() : unauthenticated();
    if (path === '/auth/login' && method === 'POST') {
      if (body.email !== contact.email || body.password !== password) {
        return fail(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
      }
      user = account();
      csrf = '';
      return success({ user });
    }
    if (path === '/auth/logout' && method === 'POST') {
      user = null;
      csrf = '';
      return success();
    }
    throw new Error(`Unexpected API call ${method} ${path}`);
  });

  return calls;
}

async function signIn(page, candidate = password) {
  await page.getByLabel('Email Address').fill(contact.email);
  await page.getByLabel('Password', { exact: true }).fill(candidate);
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
}

const volunteerListing = (items) => ({ items, total: items.length, page: 1, limit: 25 });
const volunteerApplicationListing = (items, canApply, reapplyAt = null) =>
  ({ ...volunteerListing(items), eligibility: { canApply, reapplyAt } });

test.describe('volunteer workflows', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });

  test('public listings use Central Time on a narrow screen and continue to sign-in', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await stubAccounts(page, { handlers: {
      'GET /volunteer-opportunities?page=1': ({ success }) => success(volunteerListing([{
        id: 1, title: 'Overnight kennel care', startsAt: '2037-07-03T03:00:00Z', endsAt: '2037-07-03T07:00:00Z',
        description: 'Assist overnight', duties: 'Prepare food', location: 'Shelter', remainingCapacity: 1
      }])),
      'GET /me/volunteer-applications?page=1': ({ success }) => success(volunteerApplicationListing([], true))
    } });
    await page.goto('/home');
    await page.getByRole('button', { name: 'Volunteer', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Overnight kennel care' })).toBeVisible();
    await expect(page.locator('time').first()).toContainText('10:00:00 PM CDT');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await expect(page.getByRole('button', { name: /book/i })).toHaveCount(0);
    await page.getByRole('button', { name: 'Sign In to Apply' }).click();
    await signIn(page);
    await expect(page.getByRole('heading', { name: 'Apply to Volunteer' })).toBeVisible();
  });

  test('Staff cannot see Volunteer Management or open its route', async ({ page }) => {
    const calls = await stubAccounts(page, { user: account('Staff') });
    await page.goto('/admin-dashboard');
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Volunteer Management' })).toHaveCount(0);
    await page.goto('/admin-volunteers');
    await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible();
    expect(calls.some(({ path }) => path.startsWith('/staff/volunteer-'))).toBe(false);
  });

  test('application submission prevents competing requests and displays withdrawn history', async ({ page }) => {
    const path = '/me/volunteer-applications';
    const item = { id: 1, submittedAt: '2037-01-01T16:00:00Z', status: 'Pending' };
    let visible = [];
    let allowSubmit;
    const submitting = new Promise((resolve) => { allowSubmit = resolve; });
    const calls = await stubAccounts(page, { user: account(), handlers: {
      [`GET ${path}?page=1`]: ({ success }) => success(volunteerApplicationListing(visible, visible[0]?.status !== 'Pending')),
      [`POST ${path}`]: async ({ success }) => {
        await submitting;
        visible = [item];
        return success({ application: item }, 201);
      },
      [`POST ${path}/1/withdraw`]: ({ success }) => {
        visible = [{ ...item, status: 'Withdrawn' }];
        return success({ application: visible[0] });
      }
    } });
    await page.goto('/volunteer-application');
    await expect(page.getByLabel('Full name')).toHaveAttribute('readonly', '');
    await page.getByLabel('Availability').fill('Mon/Wed');
    await page.getByLabel('Areas of interest').fill('Shelter care');
    await page.getByLabel('Reason for volunteering').fill('Support my community');
    await page.getByRole('checkbox').check();
    const submit = page.getByRole('button', { name: 'Submit Volunteer Application' });
    await submit.click();
    await expect(submit).toBeDisabled();
    allowSubmit();
    await expect(page.getByText('Pending', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Withdraw Application', exact: true }).click();
    await page.getByRole('button', { name: 'Confirm Withdraw Application' }).click();
    await expect(page.getByText('Withdrawn', { exact: true })).toBeVisible();
    await expect(submit).toBeEnabled();
    const posts = calls.filter((call) => call.method === 'POST' && call.path === path);
    expect(posts).toHaveLength(1);
    expect(posts[0].body).toEqual({ phone: contact.phone, availability: 'Mon/Wed',
      interests: 'Shelter care', reason: 'Support my community', policyAgreed: true });
  });

  test('a revoked applicant sees the Central Time eligibility date and can refresh when eligible', async ({ page }) => {
    const reapplyAt = '2037-02-12T16:00:00.000Z';
    const record = { id: 5, status: 'Revoked', submittedAt: '2037-01-01T16:00:00Z', revocationReason: 'Enrollment ended' };
    let canApply = false;
    await stubAccounts(page, { user: account(), handlers: {
      'GET /me/volunteer-applications?page=1': ({ success }) =>
        success(volunteerApplicationListing([record], canApply, canApply ? null : reapplyAt))
    } });
    await page.goto('/volunteer-application');
    const notice = page.getByRole('status').filter({ hasText: 'You can reapply' });
    await expect(notice.locator('time')).toHaveAttribute('datetime', reapplyAt);
    await expect(notice).toContainText(/Feb 12, 2037.*10:00:00 AM CST/);
    const submit = page.getByRole('button', { name: 'Submit Volunteer Application' });
    await expect(submit).toHaveCount(0);
    canApply = true;
    await Promise.all([
      page.waitForResponse((response) => response.url().endsWith('/api/v1/me/volunteer-applications?page=1') && response.ok()),
      page.getByRole('button', { name: 'Refresh Eligibility' }).click()
    ]);
    await expect(submit).toBeEnabled();
    await expect(notice).toHaveCount(0);
  });
});

test('keeps authentication compact while leaving animal browsing on the public site', async ({ page }) => {
  await stubAccounts(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/login');
  const browse = page.getByRole('button', { name: 'Browse Animals', exact: true });
  await expect(page.getByRole('heading', { name: 'Sign In' })).toBeVisible();
  await expect(page.getByText(/welcome back/i)).toHaveCount(0);
  await expect(browse).toHaveCount(0);
  const passwordField = page.getByLabel('Password', { exact: true });
  await expect(passwordField).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: 'Show password' }).click();
  await expect(passwordField).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Hide password' }).click();
  await expect(passwordField).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: 'Forgot password?' }).click();
  await expect(page.getByRole('heading', { name: 'Forgot Password?' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to Sign In' }).click();
  await page.getByRole('button', { name: 'Create One' }).click();
  await expect(page.getByRole('heading', { name: 'Create an Account' })).toBeVisible();
  await expect(browse).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sign In' })).toBeVisible();
  await page.goto('/home');
  await browse.click();
  await expect(page).toHaveURL(/\/animals$/);
});

test('dashboard shows decorative icons and keeps API totals in compact responsive cards with retry', async ({ page }) => {
  let failApplications = true;
  await stubAccounts(page, { user: account('Administrator'), handlers: {
    'GET /staff/dashboard/animals': ({ success }) => success({ total: 31, available: 12, adopted: 7 }),
    'GET /staff/dashboard/applications': ({ fail, success }) => failApplications
      ? fail(503, 'SERVICE_UNAVAILABLE', 'Unavailable') : success({ pending: 4 })
  } });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/admin-dashboard');
  await expect(page.getByText('Welcome back, Jamie')).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('service is unavailable');
  failApplications = false;
  await page.getByRole('button', { name: 'Retry application metrics' }).click();
  const cards = page.getByRole('region', { name: 'Shelter statistics' }).locator('.admin-stat-card');
  await expect(cards).toHaveCount(4);
  for (const [index, label, value] of [
    [0, 'Total Animals', '31'], [1, 'Available Animals', '12'], [2, 'Pending Applications', '4'], [3, 'Adopted Animals', '7']
  ]) {
    const card = cards.nth(index);
    await expect(card.getByRole('heading', { name: label, exact: true })).toBeVisible();
    await expect(card.getByText(value, { exact: true })).toBeVisible();
    const icon = card.locator('svg');
    await expect(icon).toHaveAttribute('aria-hidden', 'true');
    await expect(icon).toHaveAttribute('focusable', 'false');
    await expect(icon).toHaveCSS('width', '20px');
    await expect(icon.locator('..')).toHaveCSS('width', '32px');
    await expect(card.getByRole('img')).toHaveCount(0);
  }
  const iconShapes = await cards.locator('svg').evaluateAll((icons) => icons.map((icon) => icon.innerHTML));
  expect(new Set(iconShapes).size).toBe(4);
  for (const [width, rows] of [[1440, 1], [1101, 1], [900, 2], [451, 2], [390, 4], [330, 4]]) {
    await page.setViewportSize({ width, height: 900 });
    const layout = await cards.evaluateAll((items) => ({
      rows: new Set(items.map((card) => card.getBoundingClientRect().top)).size,
      maxHeight: Math.max(...items.map((card) => card.getBoundingClientRect().height)),
      fillsCard: items.every((card) => {
        const [icon, label, value] = [...card.children].map((item) => item.getBoundingClientRect());
        const rightPadding = parseFloat(getComputedStyle(card).paddingRight);
        const valueRight = card.getBoundingClientRect().right - rightPadding - card.clientLeft;
        return icon.right <= label.left && label.right <= value.left && Math.abs(value.right - valueRight) < 1
          && card.scrollWidth === card.clientWidth;
      }),
      pageWidth: document.documentElement.scrollWidth
    }));
    expect(layout).toEqual({ rows, maxHeight: 56, fillsCard: true, pageWidth: width });
  }
});

test('rejects a bad login, signs in with real request data, restores the profile and logs out', async ({ page }) => {
  const calls = await stubAccounts(page);
  await page.goto('/');
  await signIn(page, 'incorrect credentials');
  await expect(page.getByRole('alert')).toHaveText('Email or password is incorrect.');
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Featured Animals' })).toBeVisible();
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await page.reload();
  await expect(page.getByLabel('Email Address')).toHaveValue(contact.email);
  await expect(page.getByLabel('Email Address')).toHaveAttribute('readonly', '');
  await page.getByRole('button', { name: 'Log Out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign In' })).toBeVisible();
  await page.goto('/account');
  await expect(page.getByRole('heading', { name: 'Sign In' })).toBeVisible();
  expect(calls.filter(({ path }) => path === '/auth/login')).toHaveLength(2);
  expect(calls.filter(({ path }) => path === '/auth/logout')).toHaveLength(1);
});

for (const [action, animal] of [['Back to Animal Details', 'Luna'], ['Cancel', 'Max']]) {
  test(`adoption form ${action} returns to ${animal}'s details`, async ({ page }) => {
    await stubAccounts(page, { user: account() });
    await page.goto('/');
    const animalCard = page.getByRole('article').filter({ has: page.getByRole('heading', { name: animal, exact: true }) });
    const animalHeading = page.getByRole('heading', { name: animal, exact: true, level: 1 });
    await animalCard.getByRole('button', { name: 'View Details' }).click();
    await expect(animalHeading).toBeVisible();

    await page.getByRole('button', { name: 'Apply to Adopt' }).click();
    await expect(page.getByRole('heading', { name: 'Adoption Application' })).toBeVisible();
    await expect(page.getByText(`Animal: ${animal}`, { exact: true })).toBeVisible();
    await page.getByRole('button', { name: action, exact: true }).click();
    await expect(page).toHaveURL(/\/animal-details$/);
    await expect(animalHeading).toBeVisible();
    await page.reload();
    await expect(animalHeading).toBeVisible();
  });
}

test('the anonymous animal catalog shows loading, API errors, retry and filtered results', async ({ page }) => {
  let releaseResponse;
  const waitForResponse = new Promise((resolve) => { releaseResponse = resolve; });
  let recovered = false;
  await stubAccounts(page, { handlers: {
    'GET /animals?page=1&status=Available': async ({ success, fail }) => {
      await waitForResponse;
      return recovered ? success({ items: catalog, total: 2, page: 1, limit: 24 }) : fail(503, 'CATALOG_UNAVAILABLE', 'Catalog unavailable.');
    },
    'GET /animals?page=1&status=Available&q=Luna': ({ success }) => success({ items: [catalog[0]], total: 1, page: 1, limit: 24 }),
    'GET /animals?page=1&status=Available&q=No+match': ({ success }) => success({ items: [], total: 0, page: 1, limit: 24 })
  } });
  await page.goto('/animals');
  await expect(page.getByRole('status')).toHaveText('Loading animals…');
  releaseResponse();
  await expect(page.getByRole('alert')).toContainText('Catalog unavailable.');
  recovered = true;
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByRole('heading', { name: 'Max' })).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search animals' }).fill('Luna');
  await expect(page.getByRole('heading', { name: 'Luna' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Max' })).toHaveCount(0);
  await page.getByRole('searchbox', { name: 'Search animals' }).fill('No match');
  await expect(page.getByText('No animals match your search')).toBeVisible();
});

test('an internal animal picker retries a failed later page without showing partial choices', async ({ page }) => {
  const first = Array.from({ length: 100 }, (_, index) => ({ id: index + 1, name: `First-page animal ${index + 1}`, species: 'Dog' }));
  const last = [
    { id: 101, name: 'Archived animal', species: 'Dog', archivedAt: '2026-11-29T12:00:00Z' },
    { id: 102, name: 'Later animal', species: 'Cat', archivedAt: null }
  ];
  let retry = false;
  await stubAccounts(page, { user: account('Staff'), handlers: {
    'GET /staff/animals?limit=100&page=1': ({ success }) => success({ items: first, total: 102, page: 1, limit: 100 }),
    'GET /staff/animals?limit=100&page=2': ({ success, fail }) => retry
      ? success({ items: last, total: 102, page: 2, limit: 100 })
      : fail(503, 'CATALOG_UNAVAILABLE', 'Animal references unavailable.'),
    'GET /staff/adoption-appointments?limit=100&page=1': ({ success }) => success({ items: [], total: 0, page: 1, limit: 100 }),
    'GET /staff/adoption-appointments/employees': ({ success }) => success({ items: [] }),
    'GET /staff/applications?animalId=102&limit=100&page=1': ({ success }) => success({ items: [], total: 0, page: 1, limit: 100 })
  } });
  await page.goto('/admin-appointments');
  await page.getByRole('button', { name: '+ Schedule Appointment', exact: true }).click();
  const picker = page.getByRole('combobox', { name: 'Animal', exact: true });
  await expect(page.getByRole('alert')).toContainText('Animal references unavailable.');
  await expect(picker).toBeDisabled();
  await expect(picker.getByRole('option')).toHaveCount(1);
  retry = true;
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(picker).toBeEnabled();
  await expect(picker.locator('option[value="101"]')).toHaveCount(0);
  await picker.selectOption('102');
  await expect(picker).toHaveValue('102');
});

for (const [action, label, status, nextStatus, reasonLabel] of [
  ['approve', 'Approve', 'Pending', 'Approved'],
  ['reject', 'Reject', 'Pending', 'Rejected', 'Rejection reason'],
  ['cancel', 'Cancel Application', 'Approved', 'Cancelled', 'Cancellation reason'],
  ['complete', 'Complete Adoption', 'Approved', 'Completed']
]) {
  test(`${label} uses a modal with one confirmation action and guards an in-flight submission`, async ({ page }) => {
    const application = { id: 7, animal: catalog[0], applicationStatus: status, applicationDate: '2026-11-29T00:00:00.000Z' };
    const path = `/staff/applications/7/${action}`;
    let releaseResponse;
    const responseGate = new Promise((resolve) => { releaseResponse = resolve; });
    const calls = await stubAccounts(page, { user: account('Staff'), handlers: {
      'GET /staff/applications?limit=100&page=1': ({ success }) => success({ items: [application], total: 1, page: 1, limit: 100 }),
      [`POST ${path}`]: async ({ body, success }) => {
        expect(body).toEqual(reasonLabel ? { reason: 'Plans changed' } : null);
        await responseGate;
        application.applicationStatus = nextStatus;
        return success({ application });
      }
    } });
    await page.goto('/admin-applications');
    const opener = page.getByRole('button', { name: label, exact: true });
    await opener.click();
    const dialog = page.getByRole('dialog', { name: label, exact: true });
    await expect(dialog).toContainText('Luna · Application #7');
    await expect(dialog.getByRole('button')).toHaveCount(2);
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
    await opener.click();
    const confirm = dialog.getByRole('button', { name: `Confirm ${label}`, exact: true });
    if (reasonLabel) {
      await confirm.click();
      expect(calls.filter((call) => call.path === path)).toHaveLength(0);
      await dialog.getByLabel(reasonLabel).fill('Plans changed');
    }
    try {
      await confirm.click();
      await expect(dialog.getByRole('status')).toHaveText('Saving…');
      await expect(confirm).toBeDisabled();
      await expect(dialog.getByRole('button', { name: 'Cancel', exact: true })).toBeDisabled();
      await dialog.locator('form').dispatchEvent('submit');
      await page.keyboard.press('Escape');
      await expect(dialog).toBeVisible();
    } finally {
      releaseResponse();
    }
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('.status-badge')).toHaveText(nextStatus);
    expect(calls.filter((call) => call.path === path)).toHaveLength(1);
  });
}

test.describe('local appointment dates', () => {
  test.use({ timezoneId: 'America/Chicago', locale: 'en-US' });

  test('rescheduling prepopulates local fields and the employee with a single action form open', async ({ page }) => {
    const appointmentDate = '2031-01-12T02:30:34.567Z';
    const employee = { id: 4, user: { firstName: 'Jamie', lastName: 'Parker' } };
    const replacement = { id: 5, user: { firstName: 'Robin', lastName: 'Jones' } };
    const appointment = {
      id: 8, animal: catalog[0], applicationId: 7, application: { applicantFirstName: 'Taylor', applicantLastName: 'Moore' },
      appointmentType: 'Meet and Greet', appointmentStatus: 'Scheduled', appointmentDate, staffId: employee.id, staff: employee
    };
    const second = { ...appointment, id: 9, animal: catalog[1] };
    const calls = await stubAccounts(page, { user: account('Staff'), handlers: {
      'GET /staff/adoption-appointments?limit=100&page=1': ({ success }) =>
        success({ items: [appointment, second], total: 2, page: 1, limit: 100 }),
      'GET /staff/adoption-appointments/employees': ({ success }) => success({ items: [employee, replacement] }),
      'PATCH /staff/adoption-appointments/8': ({ body, success }) => {
        Object.assign(appointment, { ...body, staff: replacement });
        return success({ appointment });
      }
    } });
    await page.goto('/admin-appointments');
    const card = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Luna', exact: true }) });
    await expect(card.locator('time')).toHaveText(/Jan 11, 2031.*8:30 PM CST/);
    const reschedule = card.getByRole('button', { name: 'Reschedule', exact: true });
    await reschedule.click();
    const editor = card.locator('form');
    const assigned = editor.getByRole('combobox', { name: 'Assigned employee' });
    await expect(assigned).toHaveValue('4');
    await expect(editor.getByLabel('Date', { exact: true })).toHaveValue('2031-01-11');
    await expect(editor.getByLabel('Time', { exact: true })).toHaveValue('20:30');
    await expect(page.getByRole('button', { name: /Reschedule|Complete Appointment|Edit Notes|Schedule Appointment/ })).toHaveCount(0);
    await expect(page.getByRole('searchbox', { name: 'Search appointments' })).toBeDisabled();
    await assigned.selectOption('5');
    await editor.getByRole('button', { name: 'Save Changes' }).click();
    await expect(card.getByText('Robin Jones')).toBeVisible();
    expect(calls.find((call) => call.method === 'PATCH').body).toEqual({ action: 'reschedule', staffId: 5, appointmentDate });

    await reschedule.click();
    await expect(assigned).toHaveValue('5');
    await editor.getByLabel('Time', { exact: true }).fill('21:00');
    await editor.getByRole('button', { name: 'Save Changes' }).click();
    await expect(card.locator('time')).toHaveText(/Jan 11, 2031.*9:00 PM CST/);
    expect(calls.filter((call) => call.method === 'PATCH').at(-1).body.appointmentDate).toBe('2031-01-12T03:00:00.000Z');
  });

  test('adopter navigation stays consistent and date-only records retain their calendar day', async ({ page }) => {
    const application = {
      id: 7, animal: catalog[0], applicationStatus: 'Completed', applicationDate: '2026-11-28T00:00:00.000Z',
      adoptionCompletionDate: '2026-11-29T00:00:00.000Z', appointments: []
    };
    await stubAccounts(page, { user: account(), handlers: {
      'GET /me/applications?page=1': ({ success }) => success({ items: [application], total: 1, page: 1, limit: 25 }),
      'GET /me/favorites?page=1': ({ success }) => success({ items: [], total: 0, page: 1, limit: 25 })
    } });
    const navigation = page.getByRole('navigation', { name: 'Shelter navigation' });
    const links = ['Home', 'Browse Animals', 'Volunteer', 'Contact', 'My Applications', 'Favorites', 'My Volunteer Schedule', 'Account'];
    for (const path of ['/', '/animals', '/animals/2', '/account', '/applications', '/favorites']) {
      await page.goto(path);
      await expect(navigation.getByRole('button')).toHaveText(links);
      if (path === '/applications') {
        await expect(page.getByText('Submitted: 2026-11-28')).toBeVisible();
        await expect(page.getByText('Adopted on 2026-11-29')).toBeVisible();
        await expect(page.locator('.status-badge')).toHaveText('Completed');
      }
    }
    await page.goto('/animals/2');
    await expect(page.getByText('Photo unavailable')).toBeVisible();
    await expect(page.locator('.status-badge')).toHaveText('Available for Adoption');
    await page.getByRole('button', { name: 'Apply to Adopt' }).click();
    await expect(navigation.getByRole('button')).toHaveText(links);
    await navigation.getByRole('button', { name: 'Favorites' }).click();
    await expect(navigation.getByRole('button', { name: 'Favorites' })).toHaveAttribute('aria-current', 'page');
  });
});

test('browse filters stay compact on a narrow viewport and send every existing query field', async ({ page }) => {
  const calls = await stubAccounts(page);
  await page.setViewportSize({ width: 360, height: 760 });
  await page.goto('/animals');
  const filters = page.getByRole('region', { name: 'Animal filters' });
  await expect(filters).toBeVisible();
  await expect(filters.locator('input, select')).toHaveCount(9);
  expect(await filters.evaluate((section) => section.scrollWidth)).toBeLessThanOrEqual(await filters.evaluate((section) => section.clientWidth));
  const min = filters.getByRole('spinbutton', { name: 'Minimum age in months' });
  const max = filters.getByRole('spinbutton', { name: 'Maximum age in months' });
  expect((await min.boundingBox()).y).toBe((await max.boundingBox()).y);
  for (const [name, value] of [['Search animals', 'Luna'], ['Species', 'Cat'], ['Breed', 'Domestic Shorthair'], ['Location', 'Springfield']]) {
    await filters.getByRole('searchbox', { name, exact: true }).fill(value);
  }
  await filters.getByRole('combobox', { name: 'Gender' }).selectOption('Female');
  await filters.getByRole('combobox', { name: 'Size' }).selectOption('Small');
  await filters.getByRole('combobox', { name: 'Adoption status' }).selectOption('Reserved');
  await min.fill('6');
  await max.fill('18');
  await expect.poll(() => Object.fromEntries(new URLSearchParams(calls.filter(({ path }) => path.startsWith('/animals?')).at(-1)?.path.split('?')[1])))
    .toEqual({ page: '1', status: 'Reserved', q: 'Luna', species: 'Cat', breed: 'Domestic Shorthair', location: 'Springfield',
      gender: 'Female', size: 'Small', minAge: '6', maxAge: '18' });
});

test('registers an adopter, handles duplicate email, and requires a separate sign-in', async ({ page }) => {
  let attempts = 0;
  const calls = await stubAccounts(page, { handlers: {
    'POST /auth/register': ({ body, fail, success }) => {
      expect(body).toEqual({ ...contact, password });
      if (++attempts === 1) return fail(409, 'EMAIL_UNAVAILABLE', 'Email is already in use.');
      return success({ user: account() }, 201);
    }
  } });
  await page.goto('/');
  await page.getByRole('button', { name: 'Create One' }).click();
  await page.getByLabel('First Name').fill(contact.firstName);
  await page.getByLabel('Last Name').fill(contact.lastName);
  await page.getByLabel('Email Address').fill(contact.email);
  await page.getByLabel('Phone Number').fill(contact.phone);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByLabel('Confirm Password').fill('different test-only password');
  await page.getByRole('button', { name: 'Create Account' }).click();
  await expect(page.getByRole('alert')).toHaveText('Passwords do not match.');
  expect(calls.some(({ path }) => path === '/auth/register')).toBe(false);
  await page.getByLabel('Confirm Password').fill(password);
  await page.getByRole('button', { name: 'Create Account' }).click();
  await expect(page.getByRole('alert')).toHaveText('Email is already in use.');
  await page.getByRole('button', { name: 'Create Account' }).click();
  await expect(page.getByRole('status')).toHaveText('Your account was created. Sign in to continue.');
  expect(calls.some(({ path }) => path === '/auth/login')).toBe(false);
});

test('reports connection errors and backend rate limits, and keeps the session if logout fails', async ({ page }) => {
  let online = false;
  await stubAccounts(page, { handlers: {
    'GET /me': ({ route, fail }) => online ? fail(401, 'AUTHENTICATION_REQUIRED', 'Sign in to continue.') : route.abort(),
    'POST /auth/login': ({ body, route, success, fail }) => {
      if (!online) return route.abort();
      return body.password === password ? success({ user: account() }) : fail(429, 'RATE_LIMITED', 'Try later.');
    },
    'POST /auth/logout': ({ route }) => route.abort()
  } });
  await page.goto('/admin-users');
  await expect(page.getByRole('alert')).toContainText('Cannot reach the account service');
  await signIn(page);
  await expect(page.getByRole('alert').filter({ hasText: 'Cannot reach the account service' })).toHaveCount(2);
  online = true;
  await page.getByRole('button', { name: 'Retry session check' }).click();
  await signIn(page, 'invalid');
  await expect(page.getByRole('alert')).toContainText('Too many requests');
  await signIn(page);
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await page.getByRole('button', { name: 'Log Out' }).click();
  await expect(page.getByRole('alert')).toContainText('Cannot reach the account service');
  await expect(page.getByRole('heading', { name: 'My Account' })).toBeVisible();
});

test('updates only permitted profile fields and shows a failed update in edit mode', async ({ page }) => {
  const user = account('Adopter', { address: '12 Main St', phone: null });
  let attempts = 0;
  await stubAccounts(page, { user, handlers: {
    'PATCH /me': ({ body, fail, success }) => {
      expect(body).toEqual({ address: null, city: 'Springfield' });
      if (++attempts === 1) return fail(400, 'VALIDATION_ERROR', 'Request body failed validation.');
      return success({ user: { ...user, ...body } });
    }
  } });
  await page.goto('/account');
  await expect(page.getByLabel('First Name')).toHaveValue('Jamie');
  await page.getByRole('button', { name: 'Edit Information' }).click();
  await expect(page.getByLabel('Email Address')).toHaveValue(contact.email);
  await page.getByLabel('Street Address').fill('');
  await page.getByLabel('City').fill('Springfield');
  await page.getByRole('button', { name: 'Save Changes' }).click();
  await expect(page.getByRole('alert')).toHaveText('Check the information you entered and try again.');
  await page.getByRole('button', { name: 'Save Changes' }).click();
  await expect(page.getByRole('status')).toHaveText('Account information saved successfully.');
  await expect(page.getByLabel('Street Address')).toHaveValue('');
  await expect(page.getByLabel('City')).toHaveValue('Springfield');
  await expect(page.getByLabel('City')).toBeDisabled();
});

for (const role of ['Adopter', 'Staff', 'Manager', 'Administrator']) {
  test(`${role} sees only authorized navigation and protected pages`, async ({ page }) => {
    const calls = await stubAccounts(page, { user: account(role), handlers: {
      'GET /staff/medical-records?page=1': ({ success }) => success({ items: [], total: 0, limit: 24, page: 1 }),
      'GET /staff/users?page=1': ({ success }) => success({ items: [], total: 0, limit: 25, page: 1 })
    } });
    await page.goto('/');
    if (role === 'Adopter') {
      await expect(page.getByRole('heading', { name: 'Featured Animals' })).toBeVisible();
    } else {
      await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Animal Management' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'My Account' })).toBeVisible();
    }
    await expect(page.getByRole('button', { name: 'Staff Schedule' })).toHaveCount(['Manager', 'Administrator'].includes(role) ? 1 : 0);
    await expect(page.getByRole('button', { name: 'User Management' })).toHaveCount(role === 'Administrator' ? 1 : 0);
    if (role !== 'Adopter') {
      const nav = page.getByRole('navigation', { name: 'Internal navigation' });
      const items = await nav.getByRole('button').allTextContents();
      await nav.getByRole('button', { name: 'Medical Records', exact: true }).click();
      await expect(nav.getByRole('button', { name: 'Medical Records', exact: true })).toHaveAttribute('aria-current', 'page');
      await expect(nav.getByRole('button')).toHaveText(items.map((item) => item.trim()));
      await expect(nav.getByRole('button', { name: 'Volunteer Management', exact: true })).toHaveCount(role === 'Staff' ? 0 : 1);
      await expect(page.getByRole('button', { name: 'Log Out', exact: true })).toBeVisible();
    }
    await page.goto('/admin-users');
    if (role === 'Administrator') {
      await expect(page.getByRole('heading', { name: 'User Management' })).toBeVisible();
      await expect(page.getByText('No users found on this page.')).toBeVisible();
    } else {
      await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible();
      expect(calls.every(({ path }) => !path.startsWith('/staff/users'))).toBe(true);
    }
  });
}

test('Administrator can reach each internal screen from the same navigation and sign out from medical records', async ({ page }) => {
  const listing = ({ success }) => success({ items: [], total: 0, limit: 100, page: 1 });
  const calls = await stubAccounts(page, { user: account('Administrator'), handlers: {
    'GET /staff/medical-records?page=1': listing,
    'GET /staff/volunteer-applications?page=1': listing,
    'GET /staff/animals?archived=false&page=1': listing,
    'GET /staff/applications?limit=100&page=1': listing,
    'GET /staff/adoption-appointments?limit=100&page=1': listing,
    'GET /staff/inquiries?page=1': listing,
    'GET /staff/users?page=1': listing
  } });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/admin-medical-records');
  const nav = page.getByRole('navigation', { name: 'Internal navigation' });
  const items = [
    'Dashboard', 'Animal Management', 'Applications', 'Medical Records', 'Appointments', 'Inquiries',
    'Inventory', 'Staff Schedule', 'Volunteer Management', 'User Management', 'My Account'
  ];
  for (const [destination, heading] of [
    ['Volunteer Management', 'Volunteer Management'], ['My Account', 'My Account'], ['Staff Schedule', 'Staff Schedule'],
    ['Inventory', 'Inventory Management'], ['Appointments', 'Adoption Appointment Management'], ['Inquiries', 'Shelter Inquiries'],
    ['Applications', 'Application Management'], ['Animal Management', 'Animal Management'],
    ['User Management', 'User Management'], ['Dashboard', 'Dashboard'], ['Medical Records', 'Medical Records']
  ]) {
    await nav.getByRole('button', { name: destination, exact: true }).click();
    await expect(page.getByRole('heading', { name: heading, exact: true, level: 1 })).toBeVisible();
    await expect(nav.getByRole('button')).toHaveText(items);
    await expect(nav.getByRole('button', { name: destination, exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('button', { name: 'Log Out', exact: true })).toBeInViewport();
  }
  await page.getByRole('button', { name: 'Log Out', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sign In' })).toBeVisible();
  expect(calls.filter(({ method, path }) => method === 'POST' && path === '/auth/logout')).toHaveLength(1);
  await expect(nav).toHaveCount(0);
});

test('updates activity only after interaction and handles a revoked session', async ({ page }) => {
  const calls = await stubAccounts(page, { user: account(), handlers: {
    'POST /auth/session/activity': ({ fail }) => fail(401, 'AUTHENTICATION_REQUIRED', 'Sign in to continue.')
  } });
  await page.clock.install();
  await page.goto('/account');
  await expect(page.getByRole('heading', { name: 'My Account' })).toBeVisible();
  await page.clock.fastForward(5 * 60_000);
  expect(calls.some(({ path }) => path === '/auth/session/activity')).toBe(false);
  await page.getByRole('button', { name: 'Edit Information' }).click();
  await page.clock.fastForward(800);
  await expect(page.getByRole('status')).toHaveText('Your session ended. Sign in to continue.');
});

test('requests recovery with a generic response and submits a scrubbed reset fragment in JSON', async ({ page }) => {
  const token = 'r'.repeat(43);
  let confirmations = 0;
  await stubAccounts(page, { handlers: {
    'POST /auth/password-reset/request': ({ body, success }) => {
      expect(body).toEqual({ email: contact.email });
      return success({}, 202);
    },
    'POST /auth/password-reset/confirm': ({ body, success, fail }) => {
      expect(body).toEqual({ token, password });
      if (++confirmations === 2) return fail(400, 'INVALID_TOKEN', 'This link is invalid or expired.');
      return success();
    }
  } });
  await page.goto('/login');
  await page.getByRole('button', { name: 'Forgot password?' }).click();
  await page.getByLabel('Email Address').fill(contact.email);
  await page.getByRole('button', { name: 'Send Reset Link' }).click();
  await expect(page.getByRole('status')).toHaveText(/If an eligible account exists/);
  await page.goto(`/reset-password#token=${token}`);
  await expect(page).toHaveURL(/\/reset-password$/);
  await page.getByLabel('New Password').fill(password);
  await page.getByLabel('Confirm Password').fill(password);
  await page.getByRole('button', { name: 'Set Password' }).click();
  await expect(page.getByRole('status')).toHaveText(/Your password was reset/);
  await page.goto(`/reset-password#token=${token}`);
  await expect(page).toHaveURL(/\/reset-password$/);
  await page.getByLabel('New Password').fill(password);
  await page.getByLabel('Confirm Password').fill(password);
  await page.getByRole('button', { name: 'Set Password' }).click();
  await expect(page.getByRole('alert')).toHaveText('This link is invalid or expired.');
});

test('handles invalid activation links and activates an employee through a valid fragment', async ({ page }) => {
  const token = 'a'.repeat(43);
  let attempts = 0;
  await stubAccounts(page, { handlers: {
    'POST /auth/activation/confirm': ({ body, fail, success }) => {
      expect(body).toEqual({ token, password });
      if (++attempts === 1) return fail(400, 'INVALID_TOKEN', 'This link is invalid or expired.');
      return success();
    }
  } });
  await page.goto('/activate-account');
  await expect(page.getByRole('alert')).toHaveText('This link is missing a valid token.');
  await page.goto(`/activate-account?from=mail#token=${token}`);
  await expect(page).toHaveURL(/\/activate-account\?from=mail$/);
  await page.getByLabel('New Password').fill(password);
  await page.getByLabel('Confirm Password').fill(password);
  await page.getByRole('button', { name: 'Set Password' }).click();
  await expect(page.getByRole('alert')).toHaveText('This link is invalid or expired.');
  await page.getByRole('button', { name: 'Set Password' }).click();
  await expect(page.getByRole('status')).toHaveText('Your account is active. You can now sign in.');
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
});

test('lists, provisions, edits and resends activation for an internal account', async ({ page }) => {
  const admin = account('Administrator');
  let employee = account('Staff', {
    id: 26, firstName: 'Avery', lastName: 'Stone', fullName: 'Avery Stone', email: 'avery@example.invalid',
    accountStatus: 'PendingActivation', staff: { position: 'Animal Care', employmentStatus: 'Active', isVeterinarian: true }
  });
  let created = false;
  const calls = await stubAccounts(page, { user: admin, handlers: {
    'GET /staff/users?page=1': ({ success }) => success({ items: [admin], page: 1, limit: 25, total: created ? 26 : 25 }),
    'GET /staff/users?page=2': ({ success }) => success({ items: [employee], page: 2, limit: 25, total: 26 }),
    'POST /staff/users': ({ body, success }) => {
      expect(body).toEqual({ firstName: employee.firstName, lastName: employee.lastName, email: employee.email,
        phone: employee.phone, role: 'Staff', position: 'Animal Care', isVeterinarian: true });
      created = true;
      return success({ user: employee, delivery: 'failed' }, 201);
    },
    'GET /staff/users/26': ({ success }) => success({ user: employee }),
    'PATCH /staff/users/26': ({ body, success }) => {
      expect(body).toEqual({ role: 'Manager', position: 'Shelter Lead' });
      employee = { ...employee, role: body.role, staff: { ...employee.staff, position: body.position } };
      return success({ user: employee });
    },
    'POST /staff/users/26/activation/resend': ({ body, success }) => {
      expect(body).toBeNull();
      return success({ delivery: 'sent' }, 202);
    }
  } });
  await page.goto('/admin-users');
  await expect(page.getByText('Page 1 of 1')).toBeVisible();
  await page.getByRole('button', { name: '+ Add User' }).click();
  await page.getByLabel('First Name').fill(employee.firstName);
  await page.getByLabel('Last Name').fill(employee.lastName);
  await page.getByLabel('Email', { exact: true }).fill(employee.email);
  await page.getByLabel('Phone', { exact: true }).fill(employee.phone);
  await page.getByLabel('Position').fill('Animal Care');
  await page.getByLabel('Veterinarian').check();
  await page.getByRole('button', { name: 'Add User', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Account created' })).toContainText('email delivery failed');
  await expect(page.getByText('Page 2 of 2')).toBeVisible();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.getByLabel('Email', { exact: true })).toHaveAttribute('readonly', '');
  await page.getByLabel('Role', { exact: true }).selectOption('Manager');
  await page.getByLabel('Position').fill('Shelter Lead');
  await page.getByRole('button', { name: 'Save Changes' }).click();
  await expect(page.getByText('Shelter Lead')).toBeVisible();
  await page.getByRole('button', { name: 'Resend Activation' }).click();
  await expect(page.getByRole('status')).toHaveText('Activation email sent.');
  await page.getByRole('button', { name: 'Previous' }).click();
  await expect(page.getByText('Page 1 of 2')).toBeVisible();
  expect(calls.some(({ method }) => method === 'DELETE')).toBe(false);
});

test('keeps an Administrator form open on conflict and signs out after a self-revoking change', async ({ page }) => {
  const user = account('Administrator');
  await stubAccounts(page, { user, handlers: {
    'GET /staff/users?page=1': ({ success }) => success({ items: [user], page: 1, limit: 25, total: 1 }),
    'GET /staff/users/1': ({ success }) => success({ user }),
    'PATCH /staff/users/1': ({ body, fail, success }) => {
      if (body.accountStatus === 'Inactive') return fail(409, 'LAST_ADMINISTRATOR', 'At least one usable Administrator is required.');
      expect(body).toEqual({ isVeterinarian: true });
      return success({ user: { ...user, staff: { ...user.staff, isVeterinarian: true } } });
    }
  } });
  await page.goto('/admin-users');
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByLabel('Account Status').selectOption('Inactive');
  await page.getByRole('button', { name: 'Save Changes' }).click();
  await expect(page.getByRole('alert')).toHaveText('At least one usable Administrator is required.');
  await expect(page.getByLabel('Account Status')).toHaveValue('Inactive');
  await page.getByLabel('Account Status').selectOption('Active');
  await page.getByLabel('Veterinarian').check();
  await page.getByRole('button', { name: 'Save Changes' }).click();
  await expect(page.getByRole('status')).toHaveText('Account updated. Sign in again to continue.');
  await expect(page.getByRole('heading', { name: 'Sign In' })).toBeVisible();
});
