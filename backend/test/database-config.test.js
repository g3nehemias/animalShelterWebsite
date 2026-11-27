import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveDatabaseConfig } from '../src/database-config.js';

const local = {
  DATABASE_URL: 'postgresql://asms:fixture%40password@127.0.0.1:5544/asms?schema=public',
  POSTGRES_DB: 'asms',
  POSTGRES_USER: 'asms',
  POSTGRES_PASSWORD: 'fixture@password',
  POSTGRES_PORT: '5544',
};

test('reports only the local target and accepts identical inherited settings', () => {
  const { target, url } = resolveDatabaseConfig(local, { ...local });
  assert.deepEqual(target, { host: '127.0.0.1', port: 5544, database: 'asms', schema: 'public' });
  assert.equal(url, local.DATABASE_URL);
});

test('rejects conflicting inherited variables without disclosing their values', () => {
  for (const key of Object.keys(local)) {
    assert.throws(() => resolveDatabaseConfig(local, { [key]: 'other-value' }), (error) => {
      assert.match(error.message, new RegExp(`Inherited ${key}`));
      assert.doesNotMatch(error.message, /other-value|fixture/);
      return true;
    });
  }
});

test('allows offline Prisma checks with no .env and rejects an environment-only URL', () => {
  assert.equal(resolveDatabaseConfig(undefined, {}), undefined);
  assert.throws(() => resolveDatabaseConfig(undefined, { DATABASE_URL: local.DATABASE_URL }), /Inherited DATABASE_URL/);
});

test('rejects nonlocal hosts, mismatched targets, and URL options that could change the target', () => {
  for (const [original, replacement] of [
    ['127.0.0.1', 'db.example.invalid'],
    [':5544', ':5545'],
    ['/asms?', '/other?'],
    ['schema=public', 'schema=other'],
    ['schema=public', 'schema=public&host=db.example.invalid'],
    ['fixture%40password', 'wrong-password'],
  ]) {
    const DATABASE_URL = local.DATABASE_URL.replace(original, replacement);
    assert.throws(() => resolveDatabaseConfig({ ...local, DATABASE_URL }, {}), /DATABASE_URL/);
  }
});
