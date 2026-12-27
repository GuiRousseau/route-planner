import { expect, test } from '@playwright/test';

const startPoint = { lat: 46.8139, lon: -71.208 };
// Illustrative OpenStreetMap geometry, not an actual generated running route.
const outbound = [
  [-71.208232, 46.813799], [-71.208825, 46.81387], [-71.208771, 46.814591],
  [-71.209267, 46.814637], [-71.210037, 46.814255], [-71.211956, 46.815663],
  [-71.212522, 46.815725], [-71.212625, 46.816663], [-71.213787, 46.816539],
  [-71.215368, 46.816612], [-71.215543, 46.817432], [-71.21737, 46.81738],
  [-71.218032, 46.81813], [-71.218381, 46.818309], [-71.21962, 46.818388],
  [-71.22247, 46.817701], [-71.226325, 46.816533], [-71.228182, 46.816494],
  [-71.22891, 46.816667], [-71.22942, 46.816957], [-71.230224, 46.818274],
  [-71.231006, 46.818913], [-71.232406, 46.819418], [-71.234005, 46.81943],
].map(([lon, lat]) => ({ lat, lon }));
const route = {
  distanceMeters: 5163,
  targetDistanceMeters: 5000,
  waypoints: [...outbound, ...outbound.slice(0, -1).reverse()],
};

test.beforeEach(async ({ page }) => {
  await page.route('https://nominatim.openstreetmap.org/**', (request) =>
    request.fulfill({
      json: [{ lat: String(startPoint.lat), lon: String(startPoint.lon), display_name: 'Québec City (example)' }],
    })
  );
  await page.goto('/');
  await page.getByRole('textbox', { name: 'Address or location' }).fill('Québec City (example)');
  await page.getByRole('button', { name: 'Search Location' }).click();
  await expect(page.getByRole('heading', { name: 'Location Found' })).toBeVisible();
});

test('displays and regenerates a route from the selected location', async ({ page }, testInfo) => {
  let requests = 0;
  await page.route('**/api/route', async (request) => {
    expect(request.request().postDataJSON()).toEqual({ startPoint });
    requests++;
    await request.fulfill({
      json: requests === 1 ? route : { ...route, distanceMeters: 5100 },
    });
  });

  await page.getByRole('button', { name: 'Generate Running Route' }).click();
  await expect(page.getByRole('region', { name: 'Planned route map' })).toBeVisible();
  await expect(page.getByText('Distance: 5.16 km')).toBeVisible();
  await expect(page.locator('.route-map svg path').first()).toBeAttached();
  await page.waitForFunction(() => {
    const tiles = Array.from(document.querySelectorAll<HTMLImageElement>('.route-map img.leaflet-tile'));
    return tiles.length > 0 && tiles.every((tile) => tile.complete && tile.naturalWidth > 0);
  });
  await page.screenshot({ path: testInfo.outputPath('planned-route.png'), fullPage: true });

  await page.getByRole('button', { name: 'Regenerate Route' }).click();
  await expect(page.getByText('Distance: 5.10 km')).toBeVisible();
  expect(requests).toBe(2);
});

test('shows and dismisses a route error', async ({ page }, testInfo) => {
  await page.route('**/api/route', (request) =>
    request.fulfill({
      status: 422,
      json: { error: 'No walkable road found near the starting location. Try another location.' },
    })
  );

  await page.getByRole('button', { name: 'Generate Running Route' }).click();
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('Error 422: No walkable road found near the starting location.');
  await page.screenshot({ path: testInfo.outputPath('route-error.png'), fullPage: true, animations: 'disabled' });
  await expect(alert).toBeHidden({ timeout: 12_000 });
});
