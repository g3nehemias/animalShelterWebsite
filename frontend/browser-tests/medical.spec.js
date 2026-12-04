import { expect, test } from '@playwright/test';

const animal = { id: 42, name: 'Clover', species: 'Dog', age: 20, gender: 'Female', adoptionStatus: 'Available' };
const recordsPath = '/staff/medical-records';
const scopedPath = '/staff/animals/42/medical-records';
const internalSummary = '/staff/animals/42/health-summary';
const publicSummary = '/animals/42/health-summary';
const vet = { id: 13, fullName: 'Morgan Lee' };
const blank = {
  vaccinationStatus: 'Unknown', spayNeuterStatus: 'Unknown', generalHealthSummary: null,
  dietaryRequirements: null, behavioralSummary: null, specialCareRequirements: null
};
const record = {
  id: 1, animal, recordType: 'Checkup', examinationDate: '2026-11-29', nextDueDate: null,
  veterinarian: { id: vet.id, user: { fullName: vet.fullName } }, diagnosis: 'Private clinical detail'
};
const list = (items = [], { page = 1, limit = 24, total = items.length } = {}) => ({ items, page, limit, total });
const button = (page, name) => page.getByRole('button', { name, exact: true });

async function stub(page, handle, role = 'Staff') {
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.slice('/api/v1'.length);
    const method = request.method();
    const ok = (data, status = 200) => route.fulfill({ status, json: { success: true, data } });
    const fail = (status, code) => route.fulfill({ status, json: { success: false, error: { code, message: code } } });
    if (path === '/me') return ok({ user: {
      id: 1, firstName: 'Jamie', role, accountStatus: 'Active',
      staff: role === 'Adopter' ? null : { employmentStatus: 'Active', isVeterinarian: false }
    } });
    if (path === '/auth/csrf') return ok({ csrfToken: 'browser-csrf' });
    if (path === '/auth/session/activity') return ok({});
    if (method !== 'GET') expect(request.headers()['x-csrf-token']).toBe('browser-csrf');
    if (path === '/staff/animals') return ok(list([animal], { limit: 100 }));
    if (path === '/staff/animals/42' || path === '/animals/42') return ok({ animal });
    if (path === '/me/favorites/42') return ok({ saved: false });
    if (['/staff/applications', '/staff/adoption-appointments'].includes(path)) return ok(list());
    return handle({ path, params: Object.fromEntries(url.searchParams), method, body: request.postDataJSON(), ok, fail });
  });
}

async function openProfile(page) {
  await page.goto('/admin-animals');
  await button(page, 'View Profile').click();
}

test('medical history loads, retries API errors, and sends filters and pagination to the server', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  let failHistory = true;
  let finishRequest;
  const release = new Promise((resolve) => { finishRequest = resolve; });
  await stub(page, async ({ path, params, ok, fail }) => {
    expect(path).toBe(recordsPath);
    if (failHistory) {
      await release;
      return fail(503, 'SERVICE_UNAVAILABLE');
    }
    if (params.q) {
      expect(params).toEqual({ page: '1', q: 'Clover', recordType: 'Vaccination', veterinarianId: '13', from: '2026-11-01', to: '2026-11-30' });
      return ok(list());
    }
    return params.page === '2'
      ? ok(list([{ ...record, id: 25, diagnosis: 'Second page detail' }], { page: 2, total: 25 }))
      : ok(list([record, ...Array.from({ length: 23 }, (_, index) => ({
        ...record, id: index + 2, diagnosis: 'Historical checkup'
      }))], { total: 25 }));
  });
  await page.goto('/admin-medical-records');
  try {
    await expect(page.getByRole('status').filter({ hasText: 'Loading medical records' })).toBeVisible();
  } finally {
    finishRequest();
  }
  await expect(page.getByRole('alert')).toContainText('service is unavailable');
  failHistory = false;
  await button(page, 'Retry').click();
  await expect(page.getByText('Private clinical detail')).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(720);
  await expect(button(page, 'Log Out')).toBeInViewport();
  await button(page, 'Next').click();
  await expect(page.getByText('Page 2 of 2')).toBeVisible();
  await expect(page.getByText('Second page detail')).toBeVisible();
  await page.getByLabel('Search by animal name').fill(' Clover ');
  await page.getByLabel('Record type filter').selectOption('Vaccination');
  await page.getByLabel('Veterinarian ID').fill('13');
  await page.getByLabel('Examined from').fill('2026-11-01');
  await page.getByLabel('Examined through').fill('2026-11-30');
  await button(page, 'Apply filters').click();
  await expect(page.getByText('No medical records match these filters.')).toBeVisible();
  await button(page, 'Clear filters').click();
  await expect(page.getByText('Page 1 of 2')).toBeVisible();
});

test('scoped history starts empty, blocks entry without a veterinarian, and recovers from eligibility changes', async ({ page }) => {
  let hasVet = false;
  let saves = 0;
  await stub(page, ({ path, method, body, ok, fail }) => {
    if (path === internalSummary) return ok({ summary: blank, version: 0 });
    if (path === recordsPath + '/veterinarians') return ok(list(hasVet ? [vet] : []));
    expect(path).toBe(scopedPath);
    if (method === 'GET') return ok(list(saves === 2 ? [record] : []));
    expect(body).toMatchObject({ recordType: 'Checkup', veterinarianId: vet.id, examinationDate: '2026-11-29', diagnosis: record.diagnosis });
    if (++saves === 1) return fail(409, 'VETERINARIAN_INELIGIBLE');
    return ok({ record }, 201);
  });
  await openProfile(page);
  await button(page.getByRole('main'), 'Medical Records').click();
  await expect(page.getByText('No medical records have been added for this animal.')).toBeVisible();
  await button(page, '+ Add Record').click();
  await expect(page.getByText(/No eligible veterinarians are available/)).toBeVisible();
  await expect(button(page, 'Save Medical Record')).toBeDisabled();
  expect(saves).toBe(0);
  await button(page, 'Close Record Form').click();
  hasVet = true;
  await button(page, '+ Add Record').click();
  await page.getByLabel('Veterinarian', { exact: true }).selectOption(String(vet.id));
  await page.getByLabel('Examination date (Central Time)').fill('2026-11-29');
  await button(page, 'Save Medical Record').click();
  await expect(page.getByRole('alert')).toContainText('diagnosis');
  await page.getByLabel('Diagnosis').fill(record.diagnosis);
  await button(page, 'Save Medical Record').click();
  await expect(page.getByRole('alert')).toContainText('VETERINARIAN_INELIGIBLE');
  await expect(button(page, 'Save Medical Record')).toBeDisabled();
  await page.getByLabel('Veterinarian', { exact: true }).selectOption(String(vet.id));
  await button(page, 'Save Medical Record').click();
  await expect(page.getByText('Medical record saved.')).toBeVisible();
  await expect(page.getByText(record.diagnosis)).toBeVisible();
});

test('summary conflict reloads the current version and requires a deliberate new edit', async ({ page }) => {
  let version = 0;
  let summary = blank;
  const writes = [];
  await stub(page, ({ path, method, body, ok, fail }) => {
    if (path === scopedPath) return ok(list());
    expect(path).toBe(internalSummary);
    if (method === 'GET') return ok({ summary, version });
    writes.push(body);
    if (version === 0) {
      version = 1;
      summary = { ...summary, generalHealthSummary: 'Newer shelter notes' };
      return fail(409, 'HEALTH_SUMMARY_STALE');
    }
    expect(body).toEqual({ version: 1, dietaryRequirements: 'Measured portions' });
    summary = { ...summary, dietaryRequirements: body.dietaryRequirements };
    return ok({ summary, version: ++version });
  });
  await openProfile(page);
  await button(page, 'Edit Health Summary').click();
  await page.getByLabel('General health summary').fill('Discarded draft');
  await button(page, 'Save Health Summary').click();
  await expect(page.getByRole('alert')).toContainText('Your changes were discarded');
  await expect(page.getByText('Newer shelter notes')).toBeVisible();
  await expect(button(page, 'Save Health Summary')).toHaveCount(0);
  expect(writes).toEqual([{ version: 0, generalHealthSummary: 'Discarded draft' }]);
  await button(page, 'Edit Health Summary').click();
  await expect(page.getByLabel('General health summary')).toHaveValue('Newer shelter notes');
  await page.getByLabel('Dietary requirements').fill('Measured portions');
  await button(page, 'Save Health Summary').click();
  await expect(page.getByText('Public health summary saved.')).toBeVisible();
  await expect(page.getByText('Measured portions')).toBeVisible();
});

test('public profile retries health summary errors and renders only approved fields at mobile width', async ({ page }) => {
  let failSummary = true;
  await page.setViewportSize({ width: 390, height: 844 });
  await stub(page, ({ path, ok, fail }) => {
    expect(path).toBe(publicSummary);
    if (failSummary) return fail(503, 'SERVICE_UNAVAILABLE');
    return ok({ version: 'PRIVATE VERSION', summary: {
      ...blank, vaccinationStatus: 'UpToDate', spayNeuterStatus: 'Spayed', generalHealthSummary: 'Ready for adoption',
      behavioralSummary: 'Calm with people', specialCareRequirements: 'Check ears weekly',
      diagnosis: record.diagnosis, veterinarian: vet.fullName
    } });
  }, 'Adopter');
  await page.goto('/admin-medical-records');
  await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible();
  await page.goto('/animals/42');
  await expect(page.getByRole('alert')).toContainText('Health summary unavailable');
  failSummary = false;
  await button(page, 'Retry').click();
  const health = page.locator('.animal-care');
  await expect(health.locator('dt')).toHaveCount(6);
  for (const text of ['Up to date', 'Spayed', 'Ready for adoption', 'Calm with people', 'Check ears weekly', 'Not recorded']) {
    await expect(health.getByText(text, { exact: true })).toBeVisible();
  }
  await expect(page.locator('body')).not.toContainText(/PRIVATE VERSION|Private clinical detail|Morgan Lee/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
