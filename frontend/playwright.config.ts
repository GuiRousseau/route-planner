import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://127.0.0.1:4178',
  },
  webServer: {
    command: 'bun run dev --host 127.0.0.1 --port 4178 --strictPort',
    url: 'http://127.0.0.1:4178',
    env: { ROUTE_API_TARGET: 'http://127.0.0.1:43123' },
    reuseExistingServer: false,
  },
});
