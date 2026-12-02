import { defineConfig } from 'prisma/config';
import { verifyAsmsTarget, verifyTestDatabase } from './target.js';

const { url } = verifyAsmsTarget();
url.pathname = `/${verifyTestDatabase(process.env.ASMS_INTEGRATION_DB)}`;

export default defineConfig({
  schema: '../prisma/schema.prisma',
  migrations: { path: process.env.ASMS_INTEGRATION_MIGRATIONS || '../prisma/migrations' },
  datasource: { url: url.href },
});
