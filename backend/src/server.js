import { createApp } from './app.js';
import { readBackendEnv, resolveDatabaseConfig } from './database-config.js';
import { createDatabase } from './database.js';
import { startHttpServer } from './http-server.js';
import { resolveRuntimeConfig } from './runtime-config.js';

async function main() {
  let config;
  let databaseConfig;
  try {
    const fileEnv = readBackendEnv();
    config = resolveRuntimeConfig({ ...fileEnv, ...process.env });
    databaseConfig = resolveDatabaseConfig(fileEnv, process.env);
  } catch (error) {
    // These validators emit fixed guidance and never include setting values.
    console.error({ event: 'invalid_runtime_configuration', message: error.message });
    process.exitCode = 1;
    return;
  }

  const database = databaseConfig && createDatabase(databaseConfig);
  const app = createApp({ allowedOrigins: config.allowedOrigins, checkDatabase: database?.check });
  const runtime = await startHttpServer({ app, host: config.host, port: config.port, database });
  console.info({ event: 'http_listening', port: config.port });

  function shutdown() {
    runtime.close().catch(() => {
      console.error({ event: 'shutdown_failed' });
      process.exitCode = 1;
    });
  }
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch(() => {
  console.error({ event: 'http_startup_failed' });
  process.exitCode = 1;
});
