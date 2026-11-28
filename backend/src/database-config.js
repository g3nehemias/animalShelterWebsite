import { readFileSync } from 'node:fs';
import { parse } from 'dotenv';

const envFile = new URL('../.env', import.meta.url);
const databaseKeys = ['DATABASE_URL', 'POSTGRES_DB', 'POSTGRES_USER', 'POSTGRES_PASSWORD', 'POSTGRES_PORT'];
const identifier = /^[a-z_][a-z0-9_]{0,62}$/i;

export function resolveDatabaseConfig(fileEnv, inheritedEnv) {
  for (const key of databaseKeys) {
    if (inheritedEnv[key] !== undefined && inheritedEnv[key] !== fileEnv?.[key]) {
      throw new Error(`Inherited ${key} conflicts with backend/.env. Unset it in this shell and retry.`);
    }
  }

  if (!fileEnv) return undefined;

  for (const key of databaseKeys) {
    if (!fileEnv[key]) throw new Error(`Set ${key} in backend/.env.`);
  }

  const { POSTGRES_DB: database, POSTGRES_USER: user, POSTGRES_PASSWORD: password, POSTGRES_PORT: port } = fileEnv;
  if (!identifier.test(database) || !identifier.test(user)) {
    throw new Error('POSTGRES_DB and POSTGRES_USER must be simple PostgreSQL identifiers.');
  }
  if (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535) {
    throw new Error('POSTGRES_PORT must be an integer from 1 through 65535.');
  }
  if (password === '<replace-with-local-password>') {
    throw new Error('Replace the database password placeholders in backend/.env.');
  }

  const url = URL.parse(fileEnv.DATABASE_URL);
  if (!url || !['postgresql:', 'postgres:'].includes(url.protocol)) {
    throw new Error('DATABASE_URL must be a valid PostgreSQL URL.');
  }
  if (url.hostname !== '127.0.0.1' || (url.port || '5432') !== port || url.pathname !== `/${database}`) {
    throw new Error('DATABASE_URL must use 127.0.0.1 and match POSTGRES_PORT and POSTGRES_DB.');
  }
  if (url.hash || (url.search && url.search !== '?schema=public')) {
    throw new Error('DATABASE_URL may only specify the public schema and may not include other options or a fragment.');
  }

  let urlPassword;
  try {
    urlPassword = decodeURIComponent(url.password);
  } catch {
    throw new Error('DATABASE_URL contains an invalid password encoding.');
  }
  if (url.username !== user || urlPassword !== password) {
    throw new Error('DATABASE_URL credentials must match POSTGRES_USER and POSTGRES_PASSWORD in backend/.env.');
  }

  return { url: url.href, target: { host: url.hostname, port: Number(port), database, schema: 'public' } };
}

export function readBackendEnv() {
  try {
    return parse(readFileSync(envFile));
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error('Could not read backend/.env.');
    return undefined;
  }
}

export function loadDatabaseConfig() {
  return resolveDatabaseConfig(readBackendEnv(), process.env);
}
