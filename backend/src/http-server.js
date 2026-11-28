import { once } from 'node:events';
import { createServer } from 'node:http';

export async function startHttpServer({ app, host, port, database, shutdownTimeoutMs = 10_000 }) {
  const server = createServer(app);
  try {
    server.listen(port, host);
    await once(server, 'listening');
  } catch (error) {
    await database?.close();
    throw error;
  }

  async function drain() {
    const timeout = setTimeout(() => server.closeAllConnections(), shutdownTimeoutMs);
    timeout.unref();
    try {
      await new Promise((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
    } finally {
      clearTimeout(timeout);
      await database?.close();
    }
  }

  let shutdown;
  return { server, close: () => shutdown ??= drain() };
}
