import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { statSync } from 'node:fs';
import { cp, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyAsmsTarget, verifyDockerContainer, verifyDockerEndpoint, verifyTestDatabase } from './target.js';

const containerName = 'asms-postgres-1';
const backend = fileURLToPath(new URL('../', import.meta.url));
const migrationDirectory = fileURLToPath(new URL('../prisma/migrations/', import.meta.url));
const baselineMigrations = ['20261123000000_init', '20261128000000_authentication', '20261129000000_animal_catalog'];
const adoptionMigration = '20261129010000_adoption_workflows';
const volunteerMigration = '20261201000000_volunteer_management';
const medicalMigration = '20261202000000_medical_health_summaries';
const contactMigration = '20261203000000_contact_inquiries';
const phaseFiveMigrations = [...baselineMigrations, adoptionMigration, volunteerMigration];
const dockerEnv = { ...process.env };
for (const key of ['DOCKER_HOST', 'DOCKER_CONTEXT', 'DOCKER_TLS', 'DOCKER_TLS_VERIFY', 'DOCKER_CERT_PATH']) {
  delete dockerEnv[key];
}

function launch(executable, args, { env = process.env, timeout = 25_000 } = {}) {
  const child = spawn(executable, args, { cwd: backend, env, windowsHide: true });
  let stdout = '';
  let stderr = '';
  let launchError;
  let timedOut = false;
  child.stdout.setEncoding('utf8').on('data', (chunk) => { stdout += chunk; });
  child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
  child.stdin.on('error', () => {}); // The process can exit before reading stdin.
  child.on('error', (error) => { launchError = error.code; });
  const timer = setTimeout(() => {
    timedOut = true;
    child.kill();
  }, timeout);
  const done = new Promise((resolve) => {
    child.once('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout: stdout.trim(), stderr, launchError, timedOut });
    });
  });
  return { child, done };
}

async function run(executable, args, input, options) {
  const command = launch(executable, args, options);
  command.child.stdin.end(input);
  return command.done;
}

function sqlError(result) {
  return result.stderr.match(/ERROR:\s+([A-Z0-9]{5}):[^\r\n]*/)?.[0];
}

function requireSuccess(result, operation) {
  if (result.code === 0 && !result.timedOut) return result.stdout;
  const detail = result.timedOut ? 'timed out' : result.launchError
    ?? sqlError(result) ?? result.stderr.match(/\b(?:P\d{4}|permission denied)\b/i)?.[0]
    ?? `exit ${result.code}`;
  throw new Error(`${operation} failed (${detail}).`);
}

async function resolveDockerEndpoint() {
  if (process.env.DOCKER_HOST !== undefined) {
    throw new Error('Unset DOCKER_HOST and select a supported local Docker context.');
  }
  const context = requireSuccess(await run('docker', ['context', 'show']), 'Docker context selection');
  if (!/^[a-z0-9][a-z0-9_.+-]*$/i.test(context)) throw new Error('Docker context name could not be verified.');
  const endpoint = verifyDockerEndpoint(requireSuccess(await run('docker',
    ['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}', context], undefined, { env: dockerEnv }),
  'Docker context inspection'));
  if (endpoint.startsWith('unix://') && !statSync(endpoint.slice('unix://'.length), { throwIfNoEntry: false })?.isSocket()) {
    throw new Error('The Docker context does not point to an existing Unix socket.');
  }
  return endpoint;
}

const expectErrorFunction = `
  CREATE FUNCTION pg_temp.expect_error(statement text, expected_state text, expected_constraint text)
  RETURNS void LANGUAGE plpgsql AS $fn$
  DECLARE actual_state text; actual_constraint text;
  BEGIN
    BEGIN
      EXECUTE statement;
    EXCEPTION WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS actual_state = RETURNED_SQLSTATE, actual_constraint = CONSTRAINT_NAME;
      IF actual_state = expected_state AND actual_constraint = expected_constraint THEN
        RETURN;
      END IF;
      RAISE EXCEPTION 'Expected % (%), received % (%)',
        expected_state, expected_constraint, actual_state, actual_constraint;
    END;
    RAISE EXCEPTION 'Statement unexpectedly succeeded, expected % (%)', expected_state, expected_constraint;
  END;
  $fn$;
`;

export function rejects(sql, state, constraint) {
  return `DO $assert$ BEGIN PERFORM pg_temp.expect_error($statement$${sql}$statement$, '${state}', '${constraint}'); END $assert$;`;
}

export class IntegrationDatabase {
  #dockerHost;
  #container;
  #database;
  #user;
  #runtimeConfiguration;
  #created = false;

  #psqlArgs(database) {
    assert.ok(this.#container && this.#user, 'Docker container must be verified first.');
    if (database !== 'postgres') verifyTestDatabase(database);
    return ['--host', this.#dockerHost, 'exec', '-i', this.#container,
      'env', '-u', 'PGHOSTADDR', '-u', 'PGSERVICE', '-u', 'PGOPTIONS',
      'psql', '-X', '-w', '-qAt',
      '-h', '/var/run/postgresql', '-U', this.#user, '-d', database,
      '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose'];
  }

  async #psql(database, sql) {
    return run('docker', this.#psqlArgs(database), sql, { env: dockerEnv });
  }

  async setUp({ beforeAdoptionMigration, beforeMedicalMigration } = {}) {
    const { url, port } = verifyAsmsTarget();
    this.#user = url.username;
    this.#dockerHost = await resolveDockerEndpoint();
    const format = '{{.Id}}|{{.Name}}|{{.State.Running}}|{{.Config.Image}}|'
      + '{{index .Config.Labels "com.docker.compose.project"}}|{{index .Config.Labels "com.docker.compose.service"}}|'
      + '{{json .NetworkSettings.Ports}}';
    const info = requireSuccess(await run('docker',
      ['--host', this.#dockerHost, 'inspect', '--format', format, containerName], undefined, { env: dockerEnv }),
    'Docker inspection');
    const [id, name, running, image, project, service, ports] = info.split('|');
    this.#container = verifyDockerContainer({ id, name, running, image, project, service, ports: JSON.parse(ports) }, port);

    const cluster = requireSuccess(await this.#psql('postgres', `
      SELECT system_identifier FROM pg_control_system() WHERE current_database() = 'postgres'
        AND current_setting('server_version_num')::integer BETWEEN 170000 AND 179999
        AND EXISTS (SELECT 1 FROM pg_database WHERE datname = 'asms');
    `), 'PostgreSQL instance verification');
    if (!/^\d+$/.test(cluster)) throw new Error('Unexpected PostgreSQL cluster or version.');

    this.#database = verifyTestDatabase(`asms_integration_${randomBytes(8).toString('hex')}`);
    requireSuccess(await this.#psql('postgres', `CREATE DATABASE "${this.#database}" TEMPLATE template0;`),
      'Isolated database creation');
    this.#created = true;

    assert.equal(await this.query('SELECT current_database() || chr(124) || current_schema();'),
      `${this.#database}|public`);
    const prisma = fileURLToPath(new URL('../node_modules/prisma/build/index.js', import.meta.url));
    const options = { env: { ...process.env, ASMS_INTEGRATION_DB: this.#database }, timeout: 60_000 };
    delete options.env.ASMS_INTEGRATION_MIGRATIONS;
    requireSuccess(await run(process.execPath,
      [prisma, 'db', 'execute', '--stdin', '--config', 'integration/prisma.config.mjs'], `
      BEGIN READ ONLY;
      DO $target$ BEGIN
        IF current_database() IS DISTINCT FROM '${this.#database}' OR current_schema() IS DISTINCT FROM 'public'
          OR (SELECT system_identifier::text FROM pg_control_system()) IS DISTINCT FROM '${cluster}' THEN
          RAISE EXCEPTION 'Unexpected PostgreSQL target';
        END IF;
      END $target$;
      ROLLBACK;
    `, options), 'Isolated PostgreSQL TCP target verification');
    console.log(`Verified isolated target 127.0.0.1:${port}/${this.#database} (public).`);
    const deploy = async (settings) => requireSuccess(await run(process.execPath,
      [prisma, 'migrate', 'deploy', '--config', 'integration/prisma.config.mjs'], undefined, settings), 'Isolated Prisma migration');
    const seed = beforeAdoptionMigration ?? beforeMedicalMigration;
    if (seed) {
      const stagedMigrations = beforeAdoptionMigration ? baselineMigrations : phaseFiveMigrations;
      const temp = await realpath(tmpdir());
      const legacy = await mkdtemp(join(temp, 'asms-legacy-migrations-'));
      try {
        for (const name of [...stagedMigrations, 'migration_lock.toml']) {
          await cp(join(migrationDirectory, name), join(legacy, name), { recursive: true });
        }
        await deploy({ ...options, env: { ...options.env, ASMS_INTEGRATION_MIGRATIONS: legacy } });
        await seed(this);
      } finally {
        const resolved = await realpath(legacy);
        assert.ok(dirname(resolved) === temp && basename(resolved).startsWith('asms-legacy-migrations-'));
        await rm(resolved, { recursive: true });
      }
    }
    await deploy(options);
    assert.deepEqual((await this.query(`
      SELECT migration_name FROM "_prisma_migrations"
        WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name;
    `)).split(/\r?\n/), [...phaseFiveMigrations, medicalMigration, contactMigration]);
    url.pathname = `/${this.#database}`;
    this.#runtimeConfiguration = {
      url: url.href,
      target: { host: '127.0.0.1', port, database: this.#database, schema: 'public' }
    };
  }

  get runtimeConfiguration() {
    assert.ok(this.#created && this.#runtimeConfiguration, 'An isolated database must be fully verified first.');
    return this.#runtimeConfiguration;
  }

  async cleanUp() {
    if (!this.#created) return;
    const name = verifyTestDatabase(this.#database);
    requireSuccess(await this.#psql('postgres', `DROP DATABASE "${name}";`), 'Isolated database cleanup');
    this.#created = false;
    assert.equal(requireSuccess(await this.#psql('postgres', `
      SELECT EXISTS (SELECT 1 FROM pg_database WHERE datname = '${name}');
    `), 'Isolated database cleanup verification'), 'f');
    console.log(`Removed isolated database ${name}.`);
  }

  async query(sql) {
    return requireSuccess(await this.#psql(verifyTestDatabase(this.#database), sql), 'Isolated SQL');
  }

  async check(sql) {
    return this.query(`BEGIN; SET LOCAL statement_timeout = '8s'; ${expectErrorFunction}\n${sql}\nROLLBACK;`);
  }

  openSession(sql) {
    const session = launch('docker', this.#psqlArgs(verifyTestDatabase(this.#database)), { env: dockerEnv });
    session.child.stdin.write(`SET statement_timeout = '12s'; SET idle_in_transaction_session_timeout = '15s';\n${sql}\n`);
    return session;
  }
}

export function assertReservationConflict(result) {
  assert.notEqual(result.code, 0, 'The competing reservation unexpectedly succeeded.');
  assert.match(sqlError(result) ?? '', /23505:.*adoption_applications_one_reserved_per_animal/);
}
