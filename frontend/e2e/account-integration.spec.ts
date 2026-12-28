import { expect, test } from '@playwright/test';
import express from 'express';
import { once } from 'node:events';
import type { Server } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type ViteDevServer } from 'vite';
import { gridSnapshot } from '../../backend/src/application/use-cases/grid-snapshot.fixture';
import { createApp } from '../../backend/src/infrastructure/create-app';
import { createAuthService } from '../../backend/src/infrastructure/auth';

let backend: Server;
let frontend: ViteDevServer;
let databaseDirectory: string;
let origin: string;

test.beforeAll(async () => {
  databaseDirectory = await mkdtemp(join(tmpdir(), 'route-planner-auth-e2e-'));
  const gateway = express();
  backend = gateway.listen(0, '127.0.0.1');
  await once(backend, 'listening');
  const address = backend.address();
  if (!address || typeof address === 'string') throw new Error('Backend failed to bind');
  frontend = await createServer({
    root: process.cwd(),
    server: {
      host: '127.0.0.1',
      port: 0,
      proxy: {
        '/api': {
          target: `http://127.0.0.1:${address.port}`,
        },
      },
    },
  });
  await frontend.listen();
  const frontendAddress = frontend.httpServer?.address();
  if (!frontendAddress || typeof frontendAddress === 'string') throw new Error('Frontend failed to bind');
  origin = `http://127.0.0.1:${frontendAddress.port}`;
  const auth = await createAuthService({
    baseURL: origin,
    secret: 'test-secret-for-isolated-browser-tests-only',
    databaseDirectory,
  });
  gateway.use(await createApp({ load: async () => gridSnapshot(), save: async () => {} }, auth));
});

test.afterAll(async () => {
  if (frontend) await frontend.close();
  if (backend?.listening) await new Promise<void>((resolve, reject) => backend.close((error) => error ? reject(error) : resolve()));
  if (databaseDirectory) await rm(databaseDirectory, { recursive: true, force: true });
});

test('registers, restores a session, signs in and deletes an account through the browser', async ({ page, browser }) => {
  const email = 'runner@example.test';
  const password = 'example-password-123';
  await page.goto(origin);
  const guestSession = await page.request.get(`${origin}/api/account/session`);
  expect(await guestSession.json()).toBeNull();
  const route = await page.request.post(`${origin}/api/route`, {
    data: { startPoint: { lat: 46.8, lon: -71.2 } },
  });
  expect(route.status()).toBe(200);
  expect((await route.json()).distanceMeters).toBeGreaterThanOrEqual(4500);
  expect((await route.json()).distanceMeters).toBeLessThanOrEqual(5500);

  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel(/^Password/).fill(password);
  await page.getByRole('button', { name: 'Register' }).click();
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
  const registered = await (await page.request.get(`${origin}/api/account/session`)).json();
  expect(registered.userId).toMatch(/^password:/);
  await page.reload();
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();

  const other = await browser.newContext();
  try {
    const anonymous = await other.request.get(`${origin}/api/account/session`);
    expect(await anonymous.json()).toBeNull();
    const unauthorizedDelete = await other.request.post(`${origin}/api/auth/password/delete-user`, {
      headers: { origin },
      data: { password },
    });
    expect(unauthorizedDelete.status()).toBe(401);
  } finally {
    await other.close();
  }

  await page.getByRole('button', { name: 'Sign out' }).click();
  expect(await (await page.request.get(`${origin}/api/account/session`)).json()).toBeNull();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel(/^Password/).fill(password);
  await page.getByRole('button', { name: 'Sign in with email' }).click();
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
  expect((await (await page.request.get(`${origin}/api/account/session`)).json()).userId).toBe(registered.userId);

  await page.getByRole('button', { name: 'Delete account' }).click();
  await page.getByLabel('Confirm password').fill(password);
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Permanently delete account' }).click();
  await expect(page.getByRole('button', { name: 'Create account' })).toBeVisible();
  expect(await (await page.request.get(`${origin}/api/account/session`)).json()).toBeNull();
  const deletedSignIn = await page.request.post(`${origin}/api/auth/password/sign-in/email`, {
    headers: { origin },
    data: { email, password },
  });
  expect(deletedSignIn.status()).toBe(401);
});
