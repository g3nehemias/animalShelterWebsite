import { defineConfig } from '@playwright/test';
import { env } from 'node:process';

const origin = 'http://localhost:4174';

export default defineConfig({
  testDir: './browser-tests',
  use: { baseURL: origin, channel: env.ASMS_TEST_BROWSER_CHANNEL || undefined },
  webServer: {
    command: 'npm run dev -- --port 4174',
    url: origin,
    env: { VITE_API_BASE_URL: '/api/v1' }
  }
});
