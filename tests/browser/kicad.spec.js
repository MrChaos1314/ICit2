import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { footprint } from '../fixtures/media';
const rpRef = 'Package_DFN_QFN:QFN-56-1EP_7x7mm_P0.4mm_EP3.2x3.2mm';
const soRef = 'Package_SO:SOIC-8_3.9x4.9mm_P1.27mm';
function footprintWithModel(ref) {
  return (
    footprint.replace('Demo_2Pad', ref.split(':')[1]).slice(0, -1) +
    '\n(model "${KICAD10_3DMODEL_DIR}/Package_SO.3dshapes/Shared_Body.step" (offset (xyz 0 0 0)) (scale (xyz 1 1 1)) (rotate (xyz 0 0 0))))'
  );
}
async function create(page) {
  await page.goto('/');
  await page.getByLabel('Vault username', { exact: true }).fill('cad-user');
  await page.getByLabel('Choose a password', { exact: true }).fill('cad-passphrase-123');
  await page.getByLabel('Confirm password', { exact: true }).fill('cad-passphrase-123');
  await page.getByLabel('Include four clearly labeled example components').check();
  await page.getByRole('button', { name: 'Create encrypted inventory' }).click();
}
async function unlock(page) {
  await page.getByLabel('Vault username', { exact: true }).fill('cad-user');
  await page.getByLabel('Vault password', { exact: true }).fill('cad-passphrase-123');
  await page.getByRole('button', { name: 'Unlock inventory', exact: true }).click();
}
const region = (page) =>
  page.getByRole('region', { name: 'KiCad footprint and model matching', exact: true });

test('KiCad bundles follow model references, retain match labels offline, and merge storage locking with the compact header', async ({
  page,
  context,
}) => {
  const requests = [],
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const step = await readFile(
    'node_modules/occt-import-js/test/testfiles/simple-basic-cube/cube.stp',
  );
  await page.route('https://gitlab.com/kicad/libraries/**', async (route) => {
    const url = route.request().url();
    requests.push(url);
    await route.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': '*' },
      contentType: 'application/octet-stream',
      body: url.endsWith('.step') ? step : footprintWithModel(rpRef),
    });
  });
  await create(page);
  await expect(page.getByRole('columnheader').filter({ hasText: '4 COMPONENTS' })).toBeVisible();
  await expect(page.getByText('A little order. A lot more making.', { exact: true })).toHaveCount(
    0,
  );
  await expect(page.locator('.results-bar')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Lock storage / })).toContainText(
    'inventory.icit',
  );
  await page.getByRole('button', { name: 'Edit RP2040', exact: true }).click();
  await page.getByRole('button', { name: /^Files & CAD/ }).click();
  await expect(page.getByLabel('KiCad footprint candidate', { exact: true })).toHaveValue(rpRef);
  await expect(region(page)).toContainText('1:1 library match');
  expect(requests).toEqual([]);
  await page.getByRole('button', { name: 'Fetch footprint + 3D models', exact: true }).click();
  await expect(region(page)).toContainText('2 files ready');
  expect(requests[1]).toContain('Package_SO.3dshapes/Shared_Body.step');
  await expect(page.getByLabel('Match quality for Shared_Body.step', { exact: true })).toHaveValue(
    'library-exact',
  );
  await page
    .getByLabel('Match quality for Shared_Body.step', { exact: true })
    .selectOption('nearest');
  // Re-fetching reuses embedded bytes and preserves the user's compatibility assessment.
  await page.getByRole('button', { name: 'Fetch footprint + 3D models', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Fetch footprint + 3D models', exact: true }),
  ).toBeEnabled();
  await expect(page.locator('.attachment')).toHaveCount(2);
  await expect(page.getByLabel('Match quality for Shared_Body.step', { exact: true })).toHaveValue(
    'nearest',
  );
  await page.screenshot({ path: 'test-results/kicad-matching-desktop.png', fullPage: true });
  await page.getByRole('button', { name: 'Save component', exact: true }).click();
  const resources = page.getByRole('group', { name: 'Resources for RP2040', exact: true });
  await expect(resources.getByRole('button', { name: /^Footprints for/ })).toContainText('1:1');
  await expect(resources.getByRole('button', { name: /^3D models for/ })).toContainText('≈');
  await page.screenshot({ path: 'test-results/compact-library-desktop.png', fullPage: true });
  await page.getByRole('button', { name: /^Lock storage / }).click();
  await unlock(page);
  expect(requests).toHaveLength(4);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await unlock(page);
  await resources.getByRole('button', { name: /^3D models for/ }).click();
  await expect(
    page.getByRole('img', { name: '3D preview of Shared_Body.step', exact: true }),
  ).toBeVisible({ timeout: 30000 });
  await expect(page.locator('.media-match')).toContainText('Nearest match');
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('columnheader').filter({ hasText: '4 COMPONENTS' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Open menu', exact: true }).click();
  await page.getByRole('button', { name: /^Lock storage / }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/storage-lock-mobile.png', fullPage: true });
  await page.getByRole('button', { name: /^Lock storage / }).click();
  await expect(
    page.getByRole('heading', { name: 'Open your component library.', exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test('package suggestions stay nearest, missing models retain footprints, and manual verification is invalidated by package changes', async ({
  page,
}) => {
  await page.route('https://gitlab.com/kicad/libraries/**', async (route) => {
    await route.fulfill({
      status: route.request().url().endsWith('.step') ? 404 : 200,
      headers: { 'access-control-allow-origin': '*' },
      body: footprintWithModel(soRef),
    });
  });
  await create(page);
  await page.getByRole('button', { name: 'Add component', exact: true }).click();
  await page.getByLabel('Component name *', { exact: true }).fill('Unknown timer');
  await page.getByRole('textbox', { name: /^Package/ }).fill('SOIC-8');
  await page.getByRole('button', { name: /^Files & CAD/ }).click();
  await expect(region(page)).toContainText('Nearest match');
  await page.getByLabel('Search KiCad footprints', { exact: true }).fill(soRef);
  await expect(page.getByLabel('KiCad footprint candidate', { exact: true })).toHaveValue(soRef);
  await page.getByRole('button', { name: 'Fetch footprint + 3D models', exact: true }).click();
  await expect(region(page)).toContainText('HTTP 404');
  const assessment = page.getByLabel('Match quality for SOIC-8_3.9x4.9mm_P1.27mm.kicad_mod', {
    exact: true,
  });
  await expect(assessment).toHaveValue('nearest');
  await expect(page.locator('.attachment')).toHaveCount(1);
  await assessment.selectOption('exact');
  await page.setViewportSize({ width: 390, height: 844 });
  await assessment.scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/cad-assessment-mobile.png', fullPage: true });
  await page.getByRole('button', { name: 'Save component', exact: true }).click();
  const resources = page.getByRole('group', { name: 'Resources for Unknown timer', exact: true });
  await resources.getByRole('button', { name: /^Footprints for/ }).click();
  await expect(page.locator('.media-match')).toContainText('1:1 — verified');
  await page.getByRole('button', { name: 'Edit component & files', exact: true }).click();
  await page.getByRole('textbox', { name: /^Package/ }).fill('SOIC-16');
  await page.getByRole('button', { name: /^Files & CAD/ }).click();
  await expect(assessment).toHaveValue('unverified');
  await page.getByRole('button', { name: 'Save component', exact: true }).click();
  await expect(resources.getByRole('button', { name: /^Footprints for/ })).toContainText('?');
});
