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
  await expect(page.getByRole('region', { name: 'Planned route map' })).toBeVisible();
  await expect(page.getByText(`Distance: ${(route.distanceMeters / 1000).toFixed(2)} km`)).toBeVisible();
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
  expect(gpx.match(/<trkpt /g)).toHaveLength(route.waypoints.length);
  expect(gpx).toContain(`<trkpt lat="${route.waypoints[0].lat}" lon="${route.waypoints[0].lon}">`);
});

test('saves the real generated route through the route action menu', async ({ page }) => {
  const startPoint = { lat: 46.8, lon: -71.2 };
  await page.route('https://nominatim.openstreetmap.org/**', (request) =>
    request.fulfill({
      json: [{ lat: String(startPoint.lat), lon: String(startPoint.lon), display_name: 'Fixture location' }],
    })
  );
  await page.goto('/');
  await page.getByRole('textbox', { name: 'Address or location' }).fill('Fixture location');
  await page.getByRole('button', { name: 'Search Location' }).click();

  const routeResponse = page.waitForResponse('**/api/route');
  await page.getByRole('button', { name: 'Generate Running Route' }).click();
  const generatedRoute = await (await routeResponse).json();
  await expect(page.getByText(`Distance: ${(generatedRoute.distanceMeters / 1000).toFixed(2)} km`)).toBeVisible();

  let savedRoute: unknown;
  await page.route('**/saved-routes', async (request) => {
    expect(request.request().method()).toBe('POST');
    savedRoute = request.request().postDataJSON();
    await request.fulfill({ status: 201, json: { id: 'isolated-e2e-route' } });
  });
  await page.getByRole('button', { name: 'Download route' }).click();
  await page.getByRole('menuitem', { name: 'Save route' }).click();

  await expect(page.getByRole('alert')).toContainText('Route saved to your library.');
  expect(savedRoute).toEqual({
    name: null,
    notes: '',
    startPoint,
    distanceMeters: generatedRoute.distanceMeters,
    targetDistanceMeters: generatedRoute.targetDistanceMeters,
    waypoints: generatedRoute.waypoints,
  });
  await expect(page.getByText(`Distance: ${(generatedRoute.distanceMeters / 1000).toFixed(2)} km`)).toBeVisible();
});
