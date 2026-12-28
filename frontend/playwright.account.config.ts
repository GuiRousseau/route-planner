import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  testMatch: 'account-integration.spec.ts',
  use: { ...devices['Desktop Chrome'] },
});
