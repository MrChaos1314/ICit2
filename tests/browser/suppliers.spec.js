import { test, expect } from '@playwright/test';

const markup = (provider = 'LCSC', quantity = 2500) =>
  `<script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name: 'Fetched MCU', mpn: 'TEST-MCU', sku: provider === 'LCSC' ? 'C111' : 'MOUSER-111', category: 'Embedded/Microcontrollers', offers: { availability: 'https://schema.org/InStock', inventoryLevel: quantity } })}</script>`;
async function createAndImport(page) {
  await page.goto('/');
  await page.getByLabel('Vault username', { exact: true }).fill('supplier-user');
  await page.getByLabel('Choose a password', { exact: true }).fill('supplier-passphrase-123');
  await page.getByLabel('Confirm password', { exact: true }).fill('supplier-passphrase-123');
  await page.getByRole('button', { name: 'Create encrypted inventory' }).click();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page.locator('input[type=file]').setInputFiles({
    name: 'supplier-test.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'LCSC Part Number,Manufacture Part Number,Name,Quantity,Category,URL\nC111,TEST-MCU,My MCU,5,Resistors,https://www.mouser.com/ProductDetail/test/MCU',
    ),
  });
  await page.getByRole('button', { name: 'Preview import', exact: true }).click();
  await page.getByRole('button', { name: 'Import selected parts', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Edit My MCU', exact: true })).toBeVisible();
}
async function unlock(page) {
  await page.getByLabel('Vault username', { exact: true }).fill('supplier-user');
  await page.getByLabel('Vault password', { exact: true }).fill('supplier-passphrase-123');
  await page.getByRole('button', { name: 'Unlock inventory' }).click();
  await expect(page.getByRole('heading', { name: 'Everything on your bench.' })).toBeVisible();
}
test('manual refresh persists separate supplier stock offline and leaves curated component details untouched', async ({
  page,
  context,
}) => {
  const requests = [];
  await page.route('https://www.lcsc.com/**', async (route) => {
    requests.push(route.request().url());
    await route.fulfill({
      contentType: 'text/html',
      headers: { 'access-control-allow-origin': '*' },
      body: markup(),
    });
  });
  await createAndImport(page);
  await page.getByRole('button', { name: 'Use one My MCU' }).click();
  await expect(page.getByRole('button', { name: 'Use one My MCU' })).toBeEnabled();
  await page.getByRole('button', { name: 'Supplier updates', exact: true }).click();
  await expect(
    page.getByLabel('Refresh once when I open an inventory on this device'),
  ).not.toBeChecked();
  expect(requests).toHaveLength(0);
  await page.getByRole('button', { name: 'Refresh all', exact: true }).click();
  await expect(page.getByText(/Refresh finished. 1 updated/)).toBeVisible();
  await expect(page.getByLabel('Supplier data for My MCU', { exact: true })).toContainText(
    'In stock · 2,500 available',
  );
  await expect(page.getByLabel('Supplier data for My MCU', { exact: true })).toContainText(
    'You own: 4 pcs',
  );
  expect(requests).toHaveLength(1);
  await page.screenshot({ path: 'test-results/supplier-updates.png', fullPage: true });
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.getByRole('button', { name: 'Edit My MCU', exact: true }).click();
  await expect(page.getByLabel('Category', { exact: true })).toHaveValue('Resistors');
  await page.getByRole('button', { name: 'Supplier', exact: true }).click();
  await expect(page.getByText('Fetched MCU', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Use fetched details in this draft' }).click();
  await page.getByRole('button', { name: 'Details', exact: true }).click();
  await expect(page.getByLabel('Category', { exact: true })).toHaveValue('Microcontrollers');
  await page.getByRole('button', { name: 'Save component', exact: true }).click();
  expect(requests).toHaveLength(1);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.getByRole('button', { name: 'Lock inventory', exact: true }).click();
  await context.setOffline(true);
  await page.reload();
  await unlock(page);
  await expect(
    page
      .getByRole('row')
      .filter({ has: page.getByRole('button', { name: 'Edit Fetched MCU', exact: true }) }),
  ).toContainText('4 pcs');
  await page.getByRole('button', { name: 'Supplier updates', exact: true }).click();
  await expect(page.getByLabel('Supplier data for Fetched MCU', { exact: true })).toContainText(
    '2,500 available',
  );
  expect(requests).toHaveLength(1);
});
test('startup refresh is opt-in, uses only the selected provider, and does not repeat on settings or stock edits', async ({
  page,
}) => {
  let lcsc = 0,
    mouser = 0,
    fail = false;
  await page.route('https://www.lcsc.com/**', async (route) => {
    lcsc++;
    await route.fulfill({
      contentType: 'text/html',
      headers: { 'access-control-allow-origin': '*' },
      body: markup(),
    });
  });
  await page.route('https://www.mouser.com/**', async (route) => {
    mouser++;
    await route.fulfill(
      fail
        ? { status: 403, body: 'Forbidden', headers: { 'access-control-allow-origin': '*' } }
        : {
            contentType: 'text/html',
            headers: { 'access-control-allow-origin': '*' },
            body: markup('Mouser', 80),
          },
    );
  });
  await createAndImport(page);
  await page.getByRole('button', { name: 'Supplier updates', exact: true }).click();
  await page
    .getByRole('combobox', { name: 'Provider to refresh', exact: true })
    .selectOption('Mouser');
  await page.getByLabel('Refresh once when I open an inventory on this device').check();
  expect(mouser).toBe(0);
  expect(lcsc).toBe(0);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.getByRole('button', { name: 'Lock inventory', exact: true }).click();
  await unlock(page);
  await page.getByRole('button', { name: 'Supplier updates', exact: true }).click();
  await expect(page.getByText(/Refresh finished. 1 updated/)).toBeVisible();
  await expect(page.getByLabel('Supplier data for My MCU', { exact: true })).toContainText(
    'Mouser · In stock · 80 available',
  );
  expect(mouser).toBe(1);
  expect(lcsc).toBe(0);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.getByRole('button', { name: 'Use one My MCU' }).click();
  await expect(page.getByRole('button', { name: 'Use one My MCU' })).toBeEnabled();
  await page.getByRole('button', { name: 'Supplier updates', exact: true }).click();
  expect(mouser).toBe(1);
  fail = true;
  await page.getByRole('button', { name: 'Refresh all', exact: true }).click();
  await expect(page.getByText(/Refresh finished. 0 updated · 1 failed/)).toBeVisible();
  await expect(page.getByLabel('Supplier data for My MCU', { exact: true })).toContainText(
    '80 available',
  );
  await expect(page.getByLabel('Supplier data for My MCU', { exact: true })).toContainText(
    'previous result',
  );
  await expect(page.getByLabel('Supplier data for My MCU', { exact: true })).toContainText(
    'HTTP 403',
  );
  await page.getByLabel('Refresh once when I open an inventory on this device').uncheck();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.getByRole('button', { name: 'Lock inventory', exact: true }).click();
  await unlock(page);
  await page.getByRole('button', { name: 'Supplier updates', exact: true }).click();
  await expect(
    page.getByLabel('Refresh once when I open an inventory on this device'),
  ).not.toBeChecked();
  expect(mouser).toBe(2);
  expect(lcsc).toBe(0);
});
test('stopping a refresh prevents late responses from changing inventory, including on a phone viewport', async ({
  page,
}) => {
  let release,
    started = false;
  await page.route('https://www.lcsc.com/**', async (route) => {
    started = true;
    await new Promise((resolve) => {
      release = resolve;
    });
    await route
      .fulfill({
        contentType: 'text/html',
        headers: { 'access-control-allow-origin': '*' },
        body: markup(),
      })
      .catch(() => {});
  });
  await createAndImport(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Supplier updates', exact: true }).click();
  await page.getByRole('button', { name: 'Refresh all', exact: true }).click();
  await expect.poll(() => started).toBe(true);
  await page.getByRole('button', { name: 'Stop refresh', exact: true }).click();
  release();
  await expect(page.getByText(/Refresh stopped. 0 updated/)).toBeVisible();
  await expect(page.getByLabel('Supplier data for My MCU', { exact: true })).toContainText(
    'Not checked',
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.getByRole('button', { name: 'Lock inventory', exact: true }).click();
  await unlock(page);
  await page.getByRole('button', { name: 'Supplier updates', exact: true }).click();
  await expect(page.getByLabel('Supplier data for My MCU', { exact: true })).toContainText(
    'Not checked',
  );
});
