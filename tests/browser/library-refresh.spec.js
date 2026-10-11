import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { footprint, pdf, png } from '../fixtures/media';

const order =
  'LCSC Part Number,MPN,Name,Quantity,Category,Package\nC111,RP2040,My MCU,5,,QFN-56\nC222,TEST-R,My resistor,8,Resistors,0603';
const row = (page, name) =>
  page.getByRole('row').filter({ has: page.getByLabel(`Select ${name}`, { exact: true }) });
async function create(page) {
  await page.goto('/');
  await page.getByLabel('Vault username', { exact: true }).fill('refresh-user');
  await page.getByLabel('Choose a password', { exact: true }).fill('refresh-passphrase-123');
  await page.getByLabel('Confirm password', { exact: true }).fill('refresh-passphrase-123');
  await page.getByRole('button', { name: 'Create encrypted inventory' }).click();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'parts.csv', mimeType: 'text/csv', buffer: Buffer.from(order) });
  await page.getByRole('button', { name: 'Preview import', exact: true }).click();
  await page.getByRole('button', { name: 'Import selected parts', exact: true }).click();
  await expect(row(page, 'My MCU')).toBeVisible();
}
async function unlock(page) {
  await page.getByLabel('Vault username', { exact: true }).fill('refresh-user');
  await page.getByLabel('Vault password', { exact: true }).fill('refresh-passphrase-123');
  await page.getByRole('button', { name: 'Unlock inventory', exact: true }).click();
  await expect(row(page, 'My MCU')).toBeVisible();
}
const markup = (sku) =>
  `<script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name: 'Supplier name', mpn: sku === 'C111' ? 'RP2040' : 'TEST-R', sku, category: sku === 'C111' ? 'Embedded/Microcontrollers' : 'Resistors', image: `https://assets.example/${sku}.png` })}</script><a href="https://assets.example/${sku}.pdf">Datasheet</a>`;
async function suppliers(page, requests) {
  await page.route('https://www.lcsc.com/**', async (route) => {
    const sku = /C\d+/.exec(route.request().url())[0];
    requests.push(sku);
    await route.fulfill({
      contentType: 'text/html',
      headers: { 'access-control-allow-origin': '*' },
      body: markup(sku),
    });
  });
}

test('circuit eye branding and collapsible sidebar groups persist locally on desktop and phone', async ({
  page,
}) => {
  await create(page);
  const sidebar = page.locator('.sidebar');
  const mark = sidebar.getByRole('img', { name: 'Circuit eye with a 2-shaped pupil highlight' });
  await expect(mark).toBeVisible();
  expect(await mark.evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true);
  for (const name of ['My workbench LOCAL', 'Categories', 'Library tools']) {
    const heading = sidebar.getByRole('button', { name, exact: true });
    await heading.click();
    await expect(heading).toHaveAttribute('aria-expanded', 'false');
  }
  await expect(
    sidebar.getByRole('button', { name: 'Import components', exact: true }),
  ).toBeHidden();
  await expect(sidebar.getByRole('button', { name: /^Lock storage / })).toBeVisible();
  await page.screenshot({ path: 'test-results/circuit-eye-sidebar-desktop.png', fullPage: true });
  await page.getByRole('button', { name: 'Lock inventory', exact: true }).click();
  await unlock(page);
  await expect(sidebar.getByRole('button', { name: 'Categories', exact: true })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await sidebar.getByRole('button', { name: 'Categories', exact: true }).focus();
  await page.keyboard.press('Space');
  await expect(sidebar.getByRole('navigation', { name: 'Component categories' })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Open menu', exact: true }).click();
  await sidebar.getByRole('button', { name: 'Categories', exact: true }).click();
  await sidebar.getByRole('button', { name: 'Library tools', exact: true }).click();
  await expect(
    sidebar.getByRole('button', { name: 'Import components', exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: 'test-results/circuit-eye-sidebar-mobile.png', fullPage: true });
});

test('category reload respects selections and manual categories, with explicit overwrite for the whole inventory', async ({
  page,
}) => {
  const requests = [];
  await suppliers(page, requests);
  await create(page);
  await page.getByRole('button', { name: 'Edit My resistor', exact: true }).click();
  await page.getByLabel('Category', { exact: true }).selectOption('Diodes');
  await page.getByRole('button', { name: 'Save component', exact: true }).click();
  expect(requests).toEqual([]);
  await page.getByLabel('Select My MCU', { exact: true }).check();
  await page.getByRole('button', { name: 'Refresh categories', exact: true }).click();
  await expect(page.getByLabel('Components to refresh')).toHaveValue('selected');
  expect(requests).toEqual([]);
  await page.getByRole('button', { name: 'Refresh 1 component', exact: true }).click();
  await expect(page.getByText(/Refresh finished. 1 updated/)).toBeVisible();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(row(page, 'My MCU')).toContainText('Microcontrollers');
  await expect(row(page, 'My MCU')).toContainText('5 pcs');
  await expect(row(page, 'My resistor')).toContainText('Diodes');
  expect(requests).toEqual(['C111']);
  await page.getByRole('button', { name: 'Clear selection', exact: true }).click();
  await page.getByRole('button', { name: 'Refresh categories', exact: true }).click();
  await page.getByLabel('Components to refresh').selectOption('all');
  await page.getByRole('button', { name: 'Refresh 2 components', exact: true }).click();
  await expect(page.getByText(/Refresh finished. 0 updated.*2 skipped/)).toBeVisible();
  await page.getByLabel('Replace manually chosen categories too', { exact: true }).check();
  await page.getByRole('button', { name: 'Refresh 2 components', exact: true }).click();
  await expect(page.getByText(/Refresh finished. 1 updated/)).toBeVisible();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(row(page, 'My resistor')).toContainText('Resistors');
  await expect(row(page, 'My resistor')).toContainText('8 pcs');
});

test('resource reload embeds images, PDFs and matching CAD in bulk, reuses files, and reopens offline', async ({
  page,
}) => {
  const requests = [],
    cadRequests = [];
  await suppliers(page, requests);
  await page.route('https://assets.example/**', (route) =>
    route.fulfill({
      contentType: route.request().url().endsWith('.png') ? 'image/png' : 'application/pdf',
      headers: { 'access-control-allow-origin': '*' },
      body: route.request().url().endsWith('.png') ? png : pdf(),
    }),
  );
  const step = await readFile(
    'node_modules/occt-import-js/test/testfiles/simple-basic-cube/cube.stp',
  );
  await page.route('https://gitlab.com/kicad/libraries/**', async (route) => {
    const url = route.request().url();
    cadRequests.push(url);
    const name = decodeURIComponent(new URL(url).pathname.split('/').at(-1)).replace(
      '.kicad_mod',
      '',
    );
    const body =
      footprint.replace('Demo_2Pad', name).slice(0, -1) +
      '\n(model "${KICAD10_3DMODEL_DIR}/Package_SO.3dshapes/Shared.step"))';
    await route.fulfill({
      contentType: 'application/octet-stream',
      headers: { 'access-control-allow-origin': '*' },
      body: url.endsWith('.step') ? step : body,
    });
  });
  await create(page);
  await page.getByRole('button', { name: 'Refresh resources', exact: true }).click();
  expect(requests).toEqual([]);
  expect(cadRequests).toEqual([]);
  await page.getByRole('button', { name: 'Refresh 2 components', exact: true }).click();
  await expect(page.getByText(/Refresh finished. 2 updated/)).toBeVisible();
  await expect(page.getByText(/No exact or saved KiCad match/)).toBeVisible();
  expect(cadRequests).toHaveLength(2);
  await page.getByLabel('Include nearest KiCad matches when no exact match exists').check();
  await page.getByRole('button', { name: 'Refresh 2 components', exact: true }).click();
  await expect(page.getByText(/Refresh finished. 2 updated/)).toBeVisible();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(
    row(page, 'My MCU').getByRole('button', { name: /Footprints.*1 embedded file/ }),
  ).toBeVisible();
  await expect(
    row(page, 'My MCU').getByRole('button', { name: /Datasheets.*1 embedded file/ }),
  ).toBeVisible();
  await expect(row(page, 'My MCU')).toContainText('1:1');
  await expect(row(page, 'My resistor')).toContainText('≈');
  await expect(row(page, 'My MCU')).toContainText('5 pcs');
  await page.screenshot({ path: 'test-results/bulk-resources-desktop.png', fullPage: true });
  const count = requests.length;
  await page.context().setOffline(true);
  await page.getByRole('button', { name: 'Lock inventory', exact: true }).click();
  await unlock(page);
  expect(requests).toHaveLength(count);
  await expect(
    page.getByRole('img', { name: 'Product image for My MCU', exact: true }),
  ).toBeVisible();
  await row(page, 'My MCU')
    .getByRole('button', { name: /Datasheets.*1 embedded file/ })
    .click();
  await expect(page.getByRole('img', { name: /PDF preview of .*page 1/ })).toBeVisible();
  await expect(page.getByText('Page 1 / 2', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Resources', exact: true }).click();
  await page.screenshot({ path: 'test-results/bulk-resources-mobile.png', fullPage: true });
});

test('closing or stopping a category refresh discards late responses without fetching on reopen', async ({
  page,
}) => {
  let release,
    started = 0;
  await page.route('https://www.lcsc.com/**', async (route) => {
    started++;
    await new Promise((resolve) => {
      release = resolve;
    });
    await route
      .fulfill({
        contentType: 'text/html',
        headers: { 'access-control-allow-origin': '*' },
        body: markup('C111'),
      })
      .catch(() => {});
  });
  await create(page);
  await page.getByRole('button', { name: 'Refresh categories', exact: true }).click();
  await page.getByRole('button', { name: 'Refresh 2 components', exact: true }).click();
  await expect.poll(() => started).toBe(1);
  await page.getByRole('button', { name: 'Stop refresh', exact: true }).click();
  release();
  await expect(page.getByText(/Refresh stopped. 0 updated/)).toBeVisible();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(row(page, 'My MCU')).toContainText('Other');
  await page.getByRole('button', { name: 'Lock inventory', exact: true }).click();
  await unlock(page);
  await expect(row(page, 'My MCU')).toContainText('Other');
  expect(started).toBe(1);
});
