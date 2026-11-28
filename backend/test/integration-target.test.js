import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyAsmsTarget, verifyDockerContainer, verifyDockerEndpoint, verifyTestDatabase } from '../integration/target.js';
import { resolveDatabaseConfig } from '../src/database-config.js';

const id = 'a'.repeat(64);
const binding = (HostPort = '5432', HostIp = '127.0.0.1') => ({ HostIp, HostPort });
const inspect = (ports) => ({
  id, name: '/asms-postgres-1', running: 'true', image: 'postgres:17', project: 'asms', service: 'postgres', ports,
});

test('verifies configured PostgreSQL ports against the container binding', () => {
  for (const port of [5432, 5435, 5544]) {
    const config = resolveDatabaseConfig({
      DATABASE_URL: `postgresql://asms:fixture@127.0.0.1:${port}/asms?schema=public`,
      POSTGRES_DB: 'asms', POSTGRES_USER: 'asms', POSTGRES_PASSWORD: 'fixture', POSTGRES_PORT: String(port),
    }, {});
    assert.equal(verifyAsmsTarget(config).port, port);
    assert.equal(verifyDockerContainer(inspect({ '5432/tcp': [binding(String(port))] }), port), id);
  }
});

test('rejects wrong ports, non-loopback bindings, and extra published interfaces', () => {
  for (const ports of [
    {}, { '5432/udp': [binding()] }, { '5433/tcp': [binding()] }, { '5432/tcp': [binding('5435')] },
    { '5432/tcp': [binding('5432', '0.0.0.0')] }, { '5432/tcp': [binding('5432', '::1')] },
    { '5432/tcp': [binding(), binding('5432', '::')] }, { '5432/tcp': [binding()], '1234/tcp': [binding('1234')] },
  ]) {
    assert.throws(() => verifyDockerContainer(inspect(ports), 5432), /must publish only/);
  }
});

test('requires the expected ASMS Compose container and isolated database name', () => {
  const valid = inspect({ '5432/tcp': [binding()] });
  for (const mismatch of [{ name: '/other-postgres-1' }, { project: 'other' }, { service: 'other' },
    { running: 'false' }, { image: 'postgres:16' }, { id: 'short' }]) {
    assert.throws(() => verifyDockerContainer({ ...valid, ...mismatch }, 5432), /expected running ASMS/);
  }
  for (const name of ['asms', 'postgres', 'asms_integration_existing']) {
    assert.throws(() => verifyTestDatabase(name), /isolated ASMS integration database/);
  }
  assert.equal(verifyTestDatabase('asms_integration_0123456789abcdef'), 'asms_integration_0123456789abcdef');
});

test('allows supported local Docker endpoints and rejects remote or unrecognized transports', () => {
  for (const [endpoint, platform] of [
    ['npipe:////./pipe/dockerDesktopLinuxEngine', 'win32'], ['npipe:////./pipe/docker_engine', 'win32'],
    ['unix:///var/run/docker.sock', 'linux'], ['unix:///run/user/1000/docker.sock', 'linux'],
    ['unix:///home/developer/.docker/desktop/docker.sock', 'linux'],
    ['unix:///home/developer/.docker/run/docker.sock', 'darwin'],
  ]) {
    assert.equal(verifyDockerEndpoint(endpoint, platform, '/home/developer', 1000), endpoint);
  }
  for (const endpoint of ['tcp://127.0.0.1:2375', 'ssh://build.example.invalid', 'https://build.example.invalid',
    'unix://build.example.invalid/var/run/docker.sock', 'unix:///tmp/proxy.sock', 'unix:///run/user/2000/docker.sock']) {
    assert.throws(() => verifyDockerEndpoint(endpoint, 'linux', '/home/developer', 1000), /supported local Docker/);
  }
  assert.throws(() => verifyDockerEndpoint('npipe:////remote/pipe/docker_engine', 'win32'), /supported local Docker/);
});
