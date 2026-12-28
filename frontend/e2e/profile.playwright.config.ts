import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.PROFILE_E2E_PORT ?? '49389');
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PROFILE_E2E_PORT');

export default defineConfig({
  testDir: '.',
  testMatch: 'profile.spec.ts',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: `http://127.0.0.1:${port}`,
  },
  webServer: {
    command: `bun run dev --host 127.0.0.1 --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
  },
});
