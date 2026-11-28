import assert from 'node:assert/strict';
import test from 'node:test';
import { startHttpServer } from '../src/http-server.js';

const host = '127.0.0.1';

test('shutdown drains an in-progress HTTP response before disconnecting the database, once', async (context) => {
  const received = Promise.withResolvers();
  const release = Promise.withResolvers();
  let disconnects = 0;
  const runtime = await startHttpServer({
    app: async (_request, response) => {
      received.resolve();
      await release.promise;
      response.end('done');
    },
    host,
    port: 0,
    database: { close: async () => { disconnects += 1; } }
  });
  context.after(async () => {
    release.resolve();
    await runtime.close();
  });
  const { port } = runtime.server.address();
  const pending = fetch(`http://${host}:${port}`);
  await received.promise;
  const shutdown = runtime.close();
  assert.strictEqual(runtime.close(), shutdown);
  assert.equal(runtime.server.listening, false);
  assert.equal(disconnects, 0);
  release.resolve();
  assert.equal(await (await pending).text(), 'done');
  await shutdown;
  assert.equal(disconnects, 1);
});

test('a failed HTTP bind closes database resources', async (context) => {
  const app = (_request, response) => response.end();
  const first = await startHttpServer({ app, host, port: 0 });
  context.after(() => first.close());
  let disconnected = false;
  await assert.rejects(startHttpServer({
    app, host, port: first.server.address().port,
    database: { close: async () => { disconnected = true; } }
  }), { code: 'EADDRINUSE' });
  assert.equal(disconnected, true);
});
