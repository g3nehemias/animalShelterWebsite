import assert from 'node:assert/strict';
import test from 'node:test';
import { Router } from 'express';
import { z } from 'zod';
import { createApp } from '../src/app.js';
import { startHttpServer } from '../src/http-server.js';
import { sendSuccess } from '../src/http/responses.js';
import { validate } from '../src/http/validation.js';

async function serve(context, options) {
  const app = createApp(options);
  const runtime = await startHttpServer({ app, host: '127.0.0.1', port: 0 });
  context.after(() => runtime.close());
  const { port } = runtime.server.address();
  return (path, options) => fetch(`http://127.0.0.1:${port}/api/v1${path}`, options);
}

async function assertProblem(response, status, code, message) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { success: false, error: { code, message } });
}

function validationRoutes() {
  const router = Router();
  router.post('/test/:animalId', validate({
    params: z.object({ animalId: z.coerce.number().int().positive() }),
    query: z.object({ limit: z.coerce.number().int().min(1).max(50) }),
    body: z.strictObject({ label: z.string().trim().min(1) })
  }), (_request, response) => sendSuccess(response, response.locals.input));
  return router;
}

test('readiness reflects the most recent probe while liveness stays process-only', async (context) => {
  let available = true;
  const entries = [];
  const request = await serve(context, {
    checkDatabase: async () => {
      if (!available) throw new Error('private database connection information');
    },
    logger: { error: (entry) => entries.push(entry) }
  });

  const ready = await request('/ready');
  assert.equal(ready.status, 200);
  assert.equal(ready.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await ready.json(), { success: true, data: { status: 'ready' } });

  available = false;
  const unavailable = await request('/ready');
  const requestId = unavailable.headers.get('x-request-id');
  await assertProblem(unavailable, 503, 'SERVICE_UNAVAILABLE', 'Database is unavailable.');
  assert.deepEqual(entries, [{ event: 'request_error', requestId, status: 503, code: 'SERVICE_UNAVAILABLE' }]);
  assert.deepEqual(await (await request('/health')).json(), { status: 'ok' });

  available = true;
  assert.equal((await request('/ready')).status, 200);
});

test('readiness is unavailable without a configured database', async (context) => {
  const request = await serve(context, { logger: { error() {} } });
  await assertProblem(await request('/ready'), 503, 'SERVICE_UNAVAILABLE', 'Database is unavailable.');
});

test('CORS allows credentials and preflight only for exact configured origins', async (context) => {
  const origin = 'http://localhost:5173';
  const request = await serve(context, { allowedOrigins: [origin] });
  const actual = await request('/health', { headers: { Origin: origin } });
  assert.equal(actual.status, 200);
  assert.equal(actual.headers.get('access-control-allow-origin'), origin);
  assert.equal(actual.headers.get('access-control-allow-credentials'), 'true');
  assert.equal(actual.headers.get('access-control-expose-headers'), 'X-Request-Id');
  assert.match(actual.headers.get('vary'), /\bOrigin\b/i);

  const preflight = (value) => request('/future-write', {
    method: 'OPTIONS',
    headers: { Origin: value, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type,x-csrf-token' }
  });
  const allowed = await preflight(origin);
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get('access-control-allow-origin'), origin);
  assert.equal(allowed.headers.get('access-control-allow-credentials'), 'true');
  assert.match(allowed.headers.get('access-control-allow-methods'), /\bPOST\b/);
  assert.match(allowed.headers.get('access-control-allow-headers'), /X-CSRF-Token/i);
  for (const rejected of [await preflight('http://localhost:5174'), await request('/health', { headers: { Origin: 'null' } })]) {
    assert.equal(rejected.headers.get('access-control-allow-origin'), null);
    assert.equal(rejected.headers.get('access-control-allow-credentials'), null);
    await assertProblem(rejected, 403, 'ORIGIN_NOT_ALLOWED', 'Request origin is not allowed.');
  }
  const noOrigin = await request('/health');
  assert.equal(noOrigin.status, 200);
  assert.equal(noOrigin.headers.get('access-control-allow-origin'), null);
});

test('Zod validates body, path, and query without replacing Express request properties', async (context) => {
  const request = await serve(context, { routes: validationRoutes() });
  const post = (path, body) => request(path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  const valid = await post('/test/7?limit=2', { label: '  Scout  ' });
  assert.equal(valid.status, 200);
  assert.deepEqual(await valid.json(), {
    success: true, data: { params: { animalId: 7 }, query: { limit: 2 }, body: { label: 'Scout' } }
  });
  await assertProblem(await post('/test/0?limit=2', { label: 'Scout' }), 400, 'VALIDATION_ERROR', 'Request params failed validation.');
  await assertProblem(await post('/test/7?limit=70', { label: 'Scout' }), 400, 'VALIDATION_ERROR', 'Request query failed validation.');
  await assertProblem(await post('/test/7?limit=2', { label: ' ', password: 'hidden' }), 400, 'VALIDATION_ERROR', 'Request body failed validation.');
});

test('malformed and oversized JSON receive safe errors', async (context) => {
  const request = await serve(context, { routes: validationRoutes() });
  const post = (body) => request('/test/1?limit=2', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body
  });
  await assertProblem(await post('{"password":"redaction-test",'), 400, 'INVALID_JSON', 'Request body must contain valid JSON.');
  await assertProblem(await post(JSON.stringify({ label: 'x'.repeat(1024 * 1024) })),
    413, 'PAYLOAD_TOO_LARGE', 'Request body exceeds 1 MB.');
});

test('unknown routes still receive Helmet headers and a server-generated request identifier', async (context) => {
  const request = await serve(context);
  const response = await request('/unknown', { headers: { 'X-Request-Id': 'caller-controlled' } });
  const id = response.headers.get('x-request-id');
  assert.match(id, /^[a-f0-9-]{36}$/);
  assert.notEqual((await request('/health')).headers.get('x-request-id'), id);
  assert.equal(response.headers.get('x-powered-by'), null);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(response.headers.has('content-security-policy'));
  await assertProblem(response, 404, 'NOT_FOUND', 'Route not found.');
});

test('unexpected async errors omit exception, credentials, and request contents from the response and log', async (context) => {
  const entries = [];
  const routes = Router();
  routes.post('/failure', async (request) => {
    throw new Error(JSON.stringify({ ...request.headers, ...request.body, url: request.originalUrl }));
  });
  const request = await serve(context, { routes, logger: { error: (entry) => entries.push(entry) } });
  const response = await request('/failure?token=query-secret', {
    method: 'POST',
    headers: { Cookie: 'session=cookie-secret', Authorization: 'Bearer auth-secret', 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: 'body-secret' })
  });
  await assertProblem(response, 500, 'INTERNAL_ERROR', 'An unexpected error occurred.');
  assert.deepEqual(entries, [{
    event: 'request_error', requestId: response.headers.get('x-request-id'), status: 500, code: 'INTERNAL_ERROR'
  }]);
});
