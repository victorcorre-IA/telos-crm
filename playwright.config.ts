import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests',
  use: { baseURL: 'http://127.0.0.1:3000', browserName: 'chromium' },
  webServer: [
    { command: 'pnpm dev:api', port: 3001, timeout: 120_000 },
    { command: 'pnpm dev:web', url: 'http://127.0.0.1:3000', timeout: 120_000 },
  ],
});
