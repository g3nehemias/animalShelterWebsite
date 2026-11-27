import { homedir } from 'node:os';
import { loadDatabaseConfig } from '../src/database-config.js';

export function verifyAsmsTarget(configuration = loadDatabaseConfig()) {
  const target = configuration?.target;
  if (!target || target.host !== '127.0.0.1'
    || !Number.isInteger(target.port) || target.port < 1 || target.port > 65535
    || target.database !== 'asms' || target.schema !== 'public') {
    throw new Error('Integration tests require local ASMS at 127.0.0.1 on POSTGRES_PORT, with database asms and schema public.');
  }
  return { url: new URL(configuration.url), port: target.port };
}

export function verifyDockerEndpoint(endpoint, platform = process.platform, home = homedir(), uid = process.getuid?.()) {
  if (typeof endpoint !== 'string') throw new Error('Docker context has no verifiable local endpoint.');
  if (platform === 'win32') {
    if (/^npipe:\/\/\/\/\.\/pipe\/(?:docker_engine|dockerDesktopLinuxEngine)$/i.test(endpoint)) return endpoint;
  } else if (platform === 'linux' || platform === 'darwin') {
    const sockets = ['/var/run/docker.sock', '/run/docker.sock', `${home}/.docker/run/docker.sock`,
      `${home}/.docker/desktop/docker.sock`];
    if (Number.isInteger(uid)) sockets.push(`/run/user/${uid}/docker.sock`);
    if (sockets.some((socket) => endpoint === `unix://${socket}`)) return endpoint;
  }
  throw new Error('Integration tests require a supported local Docker socket or named pipe.');
}

export function verifyDockerContainer({ id, name, running, image, project, service, ports }, port) {
  if (!/^[a-f0-9]{64}$/.test(id) || name !== '/asms-postgres-1' || running !== 'true'
    || image !== 'postgres:17' || project !== 'asms' || service !== 'postgres') {
    throw new Error('Docker inspection did not identify the expected running ASMS PostgreSQL 17 container.');
  }

  const bindings = ports?.['5432/tcp'];
  if (Object.keys(ports ?? {}).length !== 1 || !Array.isArray(bindings) || bindings.length !== 1
    || bindings[0]?.HostIp !== '127.0.0.1' || bindings[0]?.HostPort !== String(port)) {
    throw new Error('ASMS PostgreSQL must publish only 127.0.0.1:POSTGRES_PORT to container TCP port 5432.');
  }
  return id;
}

export function verifyTestDatabase(name) {
  if (!/^asms_integration_[a-f0-9]{16}$/.test(name ?? '')) {
    throw new Error('A generated, isolated ASMS integration database name is required.');
  }
  return name;
}
