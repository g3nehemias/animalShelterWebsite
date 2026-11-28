import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveRuntimeConfig } from '../src/runtime-config.js';

test('runtime configuration defaults to loopback with cross-origin access disabled', () => {
  assert.deepEqual(resolveRuntimeConfig({}), { host: '127.0.0.1', port: 3000, allowedOrigins: [] });
  assert.deepEqual(resolveRuntimeConfig({ PORT: '4000', CORS_ALLOWED_ORIGINS: ' http://localhost:5173 ,https://example.invalid ' }), {
    host: '127.0.0.1', port: 4000, allowedOrigins: ['http://localhost:5173', 'https://example.invalid']
  });
});

test('runtime configuration rejects unsafe origins and invalid listening settings', () => {
  for (const origin of ['*', 'null', 'https://example.invalid/path', 'https://user:password@example.invalid', 'http://localhost:5173,']) {
    assert.throws(() => resolveRuntimeConfig({ CORS_ALLOWED_ORIGINS: origin }), {
      message: 'CORS_ALLOWED_ORIGINS must contain exact HTTP(S) origins separated by commas.'
    });
  }
  assert.throws(() => resolveRuntimeConfig({ PORT: '65536' }), /PORT must be an integer/);
  assert.throws(() => resolveRuntimeConfig({ HOST: ' ' }), /HOST must not be blank/);
});
