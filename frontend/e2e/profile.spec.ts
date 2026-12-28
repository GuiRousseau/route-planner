import { expect, test } from '@playwright/test';

test('edits a name and uploads a picture to a stubbed save callback', async ({ page }) => {
  await page.goto('/e2e/profile-fixture.html');
  await page.getByRole('textbox', { name: /name/i }).fill('Taylor');
  await page.getByLabel('Profile picture').setInputFiles({
    name: 'portrait.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aX8AAAAASUVORK5CYII=',
      'base64'
    ),
  });
  await page.getByRole('button', { name: 'Save profile' }).click();

  await expect(page.getByLabel('Saved profile')).toHaveText('Taylor; portrait.png (68 bytes)');
  await expect(page.getByLabel('Profile picture')).toHaveValue('');
});

test('preserves edits when the stubbed save callback fails', async ({ page }) => {
  await page.goto('/e2e/profile-fixture.html');
  await page.getByLabel('Simulate save failure').check();
  await page.getByRole('textbox', { name: /name/i }).fill('Taylor');
  await page.getByRole('button', { name: 'Save profile' }).click();

  await expect(page.getByRole('alert')).toContainText('Could not save your profile');
  await expect(page.getByRole('textbox', { name: /name/i })).toHaveValue('Taylor');
  await expect(page.getByLabel('Saved profile')).toBeEmpty();
});
