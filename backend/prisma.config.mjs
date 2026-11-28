import { defineConfig } from 'prisma/config';
import { loadDatabaseConfig } from './src/database-config.js';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: loadDatabaseConfig()?.url },
});
