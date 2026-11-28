import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.ts';

export function createDatabase(configuration, logger = console) {
  const adapter = new PrismaPg({
    connectionString: configuration.url,
    connectionTimeoutMillis: 3_000,
    statement_timeout: 3_000,
    query_timeout: 4_000
  }, {
    schema: configuration.target.schema,
    onPoolError: () => logger.error({ event: 'database_pool_error' })
  });
  const client = new PrismaClient({ adapter });

  return {
    client,
    // Prisma acquires a connection on demand. Probe with a real round trip.
    check: async () => { await client.$queryRaw`SELECT 1`; },
    close: () => client.$disconnect()
  };
}
