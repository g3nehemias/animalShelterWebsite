import { defineConfig } from '@playwright/test';
import { env } from 'node:process';

const port = Number(env.ASMS_TEST_BROWSER_PORT || 4174);
if (!Number.isInteger(port) || port < 1024 || port > 65535) {
  throw new Error('ASMS_TEST_BROWSER_PORT must be an integer between 1024 and 65535.');
}
const origin = `http://localhost:${port}`;

export default defineConfig({
  testDir: './browser-tests',
  use: { baseURL: origin, channel: env.ASMS_TEST_BROWSER_CHANNEL || undefined },
  webServer: {
    command: `npm run dev -- --port ${port}`,
    url: origin,
    env: { VITE_API_BASE_URL: '/api/v1' }
  }
});
