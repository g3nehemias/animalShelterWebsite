import assert from 'node:assert/strict';
import test from 'node:test';
import { createAccountApi } from '../src/accountApi.js';

function success(data = {}) {
  return Response.json({ success: true, data });
}

function failure(status, code, message = code) {
  return Response.json({ success: false, error: { code, message } }, { status });
}

test('uses credentials, shares concurrent CSRF fetches, and renews on login, logout and password reset', async () => {
  const calls = [];
  let count = 0;
  const api = createAccountApi('https://account.example.invalid/api/v1/', async (url, options) => {
    calls.push([url, options]);
    if (url.endsWith('/auth/csrf')) return success({ csrfToken: `csrf-${++count}` });
    return success();
  });

  await Promise.all([api.register({ email: 'example@example.invalid' }), api.requestReset('example@example.invalid')]);
  await api.login({ email: 'example@example.invalid', password: 'test-only password' });
  await api.updateProfile({ city: 'Springfield' });
  await api.logout();
  await api.resetPassword({ password: 'test-only new password', token: 'test-only token' });
  await api.activate({ password: 'test-only password', token: 'test-only token' });
  await api.me();

  assert.equal(count, 4);
  assert.ok(calls.every(([url, options]) => url.startsWith('https://account.example.invalid/api/v1/') && options.credentials === 'include'));
  assert.deepEqual(calls.filter(([, options]) => options.method !== 'GET')
    .map(([, options]) => options.headers['X-CSRF-Token']), ['csrf-1', 'csrf-1', 'csrf-1', 'csrf-2', 'csrf-2', 'csrf-3', 'csrf-4']);
  assert.equal(calls.find(([url]) => url.endsWith('/auth/logout'))[1].body, undefined);
  assert.equal(calls.at(-1)[1].headers['X-CSRF-Token'], undefined);
});

test('refreshes and retries only once on CSRF_INVALID', async () => {
  let reads = 0;
  const attempts = [];
  const api = createAccountApi(undefined, async (url, options) => {
    if (url.endsWith('/auth/csrf')) return success({ csrfToken: `csrf-${++reads}` });
    attempts.push([options.headers['X-CSRF-Token'], options.body]);
    return failure(403, 'CSRF_INVALID');
  });

  await assert.rejects(api.updateProfile({ city: null }), { status: 403, code: 'CSRF_INVALID' });
  assert.deepEqual(attempts, [['csrf-1', '{"city":null}'], ['csrf-2', '{"city":null}']]);
});

test('surfaces backend and network failures without retrying other writes', async () => {
  let response;
  let writes = 0;
  const api = createAccountApi(undefined, async (url) => {
    if (url.endsWith('/auth/csrf')) return success({ csrfToken: 'first' });
    writes += 1;
    if (!response) throw new Error('offline');
    return response;
  });

  for (const [status, code] of [[401, 'INVALID_CREDENTIALS'], [403, 'FORBIDDEN'], [409, 'EMAIL_UNAVAILABLE'], [429, 'RATE_LIMITED'], [400, 'VALIDATION_ERROR']]) {
    response = failure(status, code);
    await assert.rejects(api.login({}), { status, code });
  }
  response = null;
  await assert.rejects(api.login({}), { code: 'NETWORK_ERROR' });
  response = new Response('Bad Gateway', { status: 502 });
  await assert.rejects(api.login({}), { status: 502, code: 'SERVICE_UNAVAILABLE' });
  assert.equal(writes, 7);
});

test('a protected 401 notifies the session owner while bad credentials do not', async () => {
  const api = createAccountApi(undefined, async (path) => {
    if (path.endsWith('/auth/csrf')) return success({ csrfToken: 'first' });
    if (path.endsWith('/auth/login')) return failure(401, 'INVALID_CREDENTIALS');
    return failure(401, 'AUTHENTICATION_REQUIRED');
  });
  let expirations = 0;
  const unsubscribe = api.subscribeToSessionExpiry(() => { expirations += 1; });
  await assert.rejects(api.login({}), { code: 'INVALID_CREDENTIALS' });
  await assert.rejects(api.me(), { code: 'AUTHENTICATION_REQUIRED' });
  assert.equal(expirations, 0);
  await assert.rejects(api.activity(), { code: 'AUTHENTICATION_REQUIRED' });
  assert.equal(expirations, 1);
  await assert.rejects(api.updateProfile({ city: 'Springfield' }), { code: 'AUTHENTICATION_REQUIRED' });
  assert.equal(expirations, 2);
  unsubscribe();
  await assert.rejects(api.listInternalUsers(1), { code: 'AUTHENTICATION_REQUIRED' });
  assert.equal(expirations, 2);
});

test('ignores a profile response that arrives after logout changed the session', async () => {
  const profile = Promise.withResolvers();
  const profileStarted = Promise.withResolvers();
  const api = createAccountApi(undefined, async (path) => {
    if (path.endsWith('/auth/csrf')) return success({ csrfToken: 'first' });
    if (path.endsWith('/me')) {
      profileStarted.resolve();
      return profile.promise;
    }
    return success();
  });

  const update = api.updateProfile({ city: 'Springfield' });
  await profileStarted.promise;
  await api.logout();
  profile.resolve(success({ user: { id: 1 } }));
  await assert.rejects(update, { code: 'SESSION_CHANGED' });
});
