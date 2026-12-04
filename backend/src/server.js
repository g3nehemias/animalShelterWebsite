import { createApp } from './app.js';
import { readBackendEnv, resolveDatabaseConfig } from './database-config.js';
import { createDatabase } from './database.js';
import { startHttpServer } from './http-server.js';
import { resolveRuntimeConfig } from './runtime-config.js';
import { resolveAccountConfig } from './modules/account-config.js';
import { createAccountMailer } from './modules/account-mail.js';
import { createAccountRoutes } from './modules/account-routes.js';
import { createAnimalRoutes } from './modules/animals.js';
import { createAdoptionRoutes } from './modules/adoption.js';
import { createVolunteerRoutes } from './modules/volunteer.js';
import { createMedicalRoutes } from './modules/medical.js';
import { createContactRoutes } from './modules/contact.js';
import { pruneExpired } from './modules/sessions.js';
import { minute } from './modules/tokens.js';

async function main() {
  let config;
  let databaseConfig;
  let accountConfig;
  try {
    const fileEnv = readBackendEnv();
    const env = { ...fileEnv, ...process.env };
    config = resolveRuntimeConfig(env);
    databaseConfig = resolveDatabaseConfig(fileEnv, process.env);
    if (databaseConfig) accountConfig = resolveAccountConfig(env, config.allowedOrigins);
  } catch (error) {
    // These validators emit fixed guidance and never include setting values.
    console.error({ event: 'invalid_runtime_configuration', message: error.message });
    process.exitCode = 1;
    return;
  }

  const database = databaseConfig && createDatabase(databaseConfig);
  const routes = database && [
    createAccountRoutes({ db: database.client, config: accountConfig, mailer: createAccountMailer(accountConfig, console) }),
    createAnimalRoutes({ db: database.client, config: accountConfig }),
    createAdoptionRoutes({ db: database.client, config: accountConfig }),
    createVolunteerRoutes({ db: database.client, config: accountConfig }),
    createMedicalRoutes({ db: database.client, config: accountConfig }),
    createContactRoutes({ db: database.client, config: accountConfig })
  ];
  const app = createApp({ allowedOrigins: config.allowedOrigins, checkDatabase: database?.check, routes });
  const runtime = await startHttpServer({ app, host: config.host, port: config.port, database });
  const cleanup = database && setInterval(() => {
    pruneExpired(database.client, new Date()).catch(() => console.error({ event: 'account_cleanup_failed' }));
  }, 15 * minute).unref();
  console.info({ event: 'http_listening', port: config.port });

  function shutdown() {
    clearInterval(cleanup);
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
