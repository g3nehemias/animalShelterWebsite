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
    if (method === 'GET' && /^\/me\/favorites\/\d+$/.test(path)) return success({ saved: false });
    if (method === 'GET' && path === '/staff/dashboard/animals') return success({ total: 2, available: 2, adopted: 0 });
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
  await expect(page.getByRole('heading', { name: 'Welcome Back!' })).toBeVisible();
  await page.goto('/account');
  await expect(page.getByRole('heading', { name: 'Welcome Back!' })).toBeVisible();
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
      : fail(503, 'CATALOG_UNAVAILABLE', 'Animal references unavailable.')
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
  await expect(page.getByRole('heading', { name: 'Welcome Back!' })).toBeVisible();
});
