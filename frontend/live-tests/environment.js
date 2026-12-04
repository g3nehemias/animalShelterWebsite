import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { verifyAsmsTarget, verifyTestDatabase } from '../../backend/integration/target.js';
import { createApp } from '../../backend/src/app.js';
import { readBackendEnv } from '../../backend/src/database-config.js';
import { createDatabase } from '../../backend/src/database.js';
import { startHttpServer } from '../../backend/src/http-server.js';
import { resolveAccountConfig } from '../../backend/src/modules/account-config.js';
import { createAccountMailer } from '../../backend/src/modules/account-mail.js';
import { createAccountRoutes } from '../../backend/src/modules/account-routes.js';
import { createAnimalRoutes } from '../../backend/src/modules/animals.js';
import { createAdoptionRoutes } from '../../backend/src/modules/adoption.js';
import { createMedicalRoutes } from '../../backend/src/modules/medical.js';
import { createContactRoutes } from '../../backend/src/modules/contact.js';
import { createVolunteerRoutes } from '../../backend/src/modules/volunteer.js';
import viteConfig from '../vite.config.js';

const host = '127.0.0.1';
const frontend = fileURLToPath(new URL('../', import.meta.url));
const mailpit = 'http://127.0.0.1:8025';
const runId = randomBytes(8).toString('hex');
const privatePasswordPattern = /asms-live-[A-Za-z0-9_-]{30,}/g;
const privateTokenPattern = /[A-Za-z0-9_-]{43,}/g;
const recipients = new Set();
const logger = { error: ({ event }) => console.error(event || 'test_api_error') };

export function testPassword() {
  return `asms-live-${randomBytes(24).toString('base64url')}`;
}

export function testAddress(label) {
  const email = `asms-live-${runId}-${label}@example.invalid`;
  recipients.add(email);
  return email;
}

export function sanitized(error) {
  const message = (error?.message ?? 'Unexpected error').replace(privatePasswordPattern, '[redacted]')
    .replace(privateTokenPattern, '[redacted]');
  return new Error(message);
}

export async function primarySnapshot() {
  const { url, port } = verifyAsmsTarget();
  const database = createDatabase({ url: url.href, target: { host, port, database: 'asms', schema: 'public' } }, logger);
  try {
    return await database.client.$transaction(async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      const [target] = await tx.$queryRaw`SELECT current_database() AS name, current_schema() AS schema`;
      assert.deepEqual(target, { name: 'asms', schema: 'public' });
      const [administrators] = await tx.$queryRaw`
        SELECT count(*)::int AS count FROM public.users WHERE role = 'Administrator'`;
      assert.ok(administrators.count >= 1, 'Expected an existing Administrator in the primary database.');
      const [existing] = await tx.$queryRaw`
        SELECT (SELECT count(*)::int FROM public.users) AS "accountCount",
               (SELECT count(*)::int FROM public.animals WHERE name = 'Buddy') AS "buddyCount"`;
      const relations = await tx.$queryRaw`
        SELECT relname AS name, relkind::text AS kind
        FROM pg_catalog.pg_class WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'S') ORDER BY relname`;
      const fingerprints = new Map();
      for (const { name, kind } of relations) {
        assert.match(name, /^[A-Za-z0-9_]+$/);
        const relation = `"public"."${name}"`;
        const sql = kind === 'S'
          ? `SELECT md5(last_value::text || ':' || is_called::text) AS digest FROM ${relation}`
          : `SELECT md5(coalesce(string_agg(value, '' ORDER BY value), '')) AS digest
             FROM (SELECT md5(to_jsonb(row_data)::text) AS value FROM ${relation} row_data) rows`;
        const [{ digest }] = await tx.$queryRawUnsafe(sql);
        fingerprints.set(name, digest);
      }
      return { fingerprints, administratorCount: administrators.count, ...existing };
    }, { isolationLevel: 'RepeatableRead', timeout: 15_000 });
  } finally {
    await database.close();
  }
}

export async function withLiveServers(isolated, database, run) {
  const name = verifyTestDatabase(isolated.runtimeConfiguration.target.database);
  const [identity] = await database.client.$queryRaw`SELECT current_database() AS name`;
  assert.equal(identity.name, name, 'Test API must use the verified disposable database.');

  let app;
  let frontendServer;
  let api;
  const temp = await realpath(tmpdir());
  const cache = await mkdtemp(join(temp, 'asms-live-vite-'));
  const previousBase = process.env.VITE_API_BASE_URL;
  try {
    api = await startHttpServer({ host, port: 0, app: (request, response) => {
      if (app) app(request, response);
      else response.writeHead(503).end();
    } });
    const { port } = api.server.address();
    const apiOrigin = `http://${host}:${port}`;
    process.env.VITE_API_BASE_URL = '/api/v1';
    frontendServer = await createServer({
      ...viteConfig,
      configFile: false,
      envDir: false,
      root: frontend,
      cacheDir: cache,
      server: { ...viteConfig.server, host, port: 0, proxy: { '/api': apiOrigin } }
    });
    await frontendServer.listen();
    const origin = `http://${host}:${frontendServer.httpServer.address().port}`;
    const config = resolveAccountConfig({
      APP_PUBLIC_URL: origin,
      SESSION_SECRET: randomBytes(32).toString('hex'),
      MAIL_MODE: 'local',
      MAIL_CAPTURE_PORT: readBackendEnv().MAIL_CAPTURE_PORT
    }, [origin]);
    const routes = [createAccountRoutes({ db: database.client, config, mailer: createAccountMailer(config, logger), logger }),
      createAnimalRoutes({ db: database.client, config }), createAdoptionRoutes({ db: database.client, config }),
      createVolunteerRoutes({ db: database.client, config }), createMedicalRoutes({ db: database.client, config }),
      createContactRoutes({ db: database.client, config })];
    const accountApp = createApp({ allowedOrigins: [origin], checkDatabase: database.check, routes, logger });
    app = (request, response) => {
      response.setHeader('X-ASMS-Live-Test', runId);
      accountApp(request, response);
    };
    const ready = await fetch(`${origin}/api/v1/ready`, { signal: AbortSignal.timeout(5_000) });
    assert.ok(ready.ok && ready.headers.get('X-ASMS-Live-Test') === runId,
      'The frontend proxy must reach only the disposable test API.');
    await ready.body.cancel();
    await run({
      origin,
      stopApi: () => api.close(),
      async restartApi() { api = await startHttpServer({ host, port, app }); }
    });
  } finally {
    if (previousBase === undefined) delete process.env.VITE_API_BASE_URL;
    else process.env.VITE_API_BASE_URL = previousBase;
    const closed = await Promise.allSettled([frontendServer?.close(), api?.close()]);
    const cachePath = await realpath(cache);
    assert.ok(dirname(cachePath) === temp && basename(cachePath).startsWith('asms-live-vite-'), 'Unexpected test cache directory.');
    await rm(cachePath, { recursive: true });
    assert.ok(closed.every(({ status }) => status === 'fulfilled'), 'Could not close all disposable HTTP listeners.');
  }
}

async function mailJson(path) {
  const response = await fetch(mailpit + path, { signal: AbortSignal.timeout(4_000) });
  assert.ok(response.ok, `Mailpit returned HTTP ${response.status}.`);
  return response.json();
}

async function messagesFor(email) {
  assert.ok(recipients.has(email), 'Mailpit searches must be scoped to this run.');
  const { messages } = await mailJson(`/api/v1/search?${new URLSearchParams({ query: `to:${email}` })}`);
  return messages.filter((message) => message.To?.some(({ Address }) => Address === email));
}

export async function readMailLink({ email, subject, origin, path, excludeId }) {
  const deadline = Date.now() + 12_000;
  while (Date.now() < deadline) {
    const match = (await messagesFor(email)).find(({ Subject, ID }) => Subject === subject && ID !== excludeId);
    if (match) {
      const detail = await mailJson(`/api/v1/message/${encodeURIComponent(match.ID)}`);
      const link = URL.parse(detail.Text.match(/https?:\/\/[^\s]+/)?.[0] ?? '');
      assert.ok(link?.origin === origin && link.pathname === path && /^#token=[A-Za-z0-9_-]{43}$/.test(link.hash),
        'The delivered email must link to the disposable frontend and include a confirmation fragment.');
      return { id: match.ID, link: link.href };
    }
    await delay(200);
  }
  assert.fail('The expected test email did not arrive in local Mailpit.');
}

export async function cleanTestMail() {
  const swagger = await mailJson('/api/v1/swagger.json');
  const options = swagger.paths['/api/v1/messages'].delete.parameters[0].schema.properties;
  assert.equal(options.IDs?.items?.type, 'string', 'Mailpit must support deletion by explicit message ID.');
  const messages = (await Promise.all([...recipients].map(messagesFor))).flat();
  const ids = [...new Set(messages.map(({ ID }) => ID))];
  if (!ids.length) return 0;
  assert.ok(ids.every((id) => typeof id === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(id)), 'Invalid test message ID.');
  const response = await fetch(`${mailpit}/api/v1/messages`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ IDs: ids }),
    signal: AbortSignal.timeout(4_000)
  });
  assert.ok(response.ok, `Scoped Mailpit cleanup returned HTTP ${response.status}.`);
  assert.ok((await Promise.all([...recipients].map(messagesFor))).every((remaining) => remaining.length === 0),
    'Test messages remain in Mailpit.');
  return ids.length;
}
