import { expect, test } from '@playwright/test';
import type { Server } from 'node:http';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createApp } from '../../backend/src/infrastructure/create-app';
import { gridSnapshot } from '../../backend/src/application/use-cases/grid-snapshot.fixture';

let server: Server;

test.beforeAll(async () => {
  const app = await createApp({ load: async () => gridSnapshot(), save: async () => {} });
  server = app.listen(43123, '127.0.0.1');
  await once(server, 'listening');
});

test.afterAll(async () => {
  if (server?.listening) {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
});

test('generates a real route through the Vite proxy', async ({ page }) => {
  await page.route('https://nominatim.openstreetmap.org/**', (request) =>
    request.fulfill({
      json: [{ lat: '46.8', lon: '-71.2', display_name: 'Fixture location' }],
    })
  );
  await page.goto('/');
  await page.getByRole('textbox', { name: 'Address or location' }).fill('Fixture location');
  await page.getByRole('button', { name: 'Search Location' }).click();
  const response = page.waitForResponse('**/api/route');
  await page.getByRole('button', { name: 'Generate Running Route' }).click();
  const result = await response;
  expect(result.status()).toBe(200);
  const route = await result.json();
  expect(route.distanceMeters).toBeGreaterThanOrEqual(4500);
  expect(route.distanceMeters).toBeLessThanOrEqual(5500);
  expect(route.waypoints.length).toBeGreaterThan(2);
  expect(route.waypoints[0]).toEqual(route.waypoints.at(-1));
  expect(new Set(route.waypoints.map((point: { lat: number; lon: number }) => `${point.lat},${point.lon}`)).size)
    .toBeGreaterThan(route.waypoints.length / 2);
  await expect(page.getByRole('region', { name: 'Planned route map' })).toBeVisible();
  await expect(page.getByText(`Distance: ${(route.distanceMeters / 1000).toFixed(2)} km`)).toBeVisible();
  const regeneration = page.waitForResponse('**/api/route');
  await page.getByRole('button', { name: 'Regenerate Route' }).click();
  const regeneratedResponse = await regeneration;
  expect(regeneratedResponse.status()).toBe(200);
  const regenerated = await regeneratedResponse.json();
  expect(regenerated.distanceMeters).toBeGreaterThanOrEqual(4500);
  expect(regenerated.distanceMeters).toBeLessThanOrEqual(5500);
  expect(regenerated.waypoints[0]).toEqual(regenerated.waypoints.at(-1));
  await expect(page.getByText(`Distance: ${(regenerated.distanceMeters / 1000).toFixed(2)} km`)).toBeVisible();
  const heading = await page.getByRole('heading', { name: 'Planned Route' }).boundingBox();
  const downloadButton = await page.getByRole('button', { name: 'Download route' }).boundingBox();
  expect(heading).not.toBeNull();
  expect(downloadButton).not.toBeNull();
  expect(downloadButton!.x).toBeGreaterThan(heading!.x + heading!.width);
  expect(downloadButton!.y).toBeLessThan(heading!.y + heading!.height);
  expect(downloadButton!.y + downloadButton!.height).toBeGreaterThan(heading!.y);
  await page.getByRole('button', { name: 'Download route' }).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: 'Download GPX' }).click(),
  ]);
  const path = await download.path();
  if (!path) throw new Error('GPX download was not saved');
  const gpx = await readFile(path, 'utf8');
  expect(download.suggestedFilename()).toBe('route.gpx');
  expect(gpx.match(/<trkpt /g)).toHaveLength(regenerated.waypoints.length);
  expect(gpx).toContain(`<trkpt lat="${regenerated.waypoints[0].lat}" lon="${regenerated.waypoints[0].lon}">`);
});
