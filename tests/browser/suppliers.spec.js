import { test, expect } from '@playwright/test';

const markup = (provider = 'LCSC', quantity = 2500, image) =>
  `<script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name: 'Fetched MCU', mpn: 'TEST-MCU', sku: provider === 'LCSC' ? 'C111' : 'MOUSER-111', category: 'Embedded/Microcontrollers', image, offers: { availability: 'https://schema.org/InStock', inventoryLevel: quantity } })}</script>`;
async function createAndImport(page, category = 'Resistors') {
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
      `LCSC Part Number,Manufacture Part Number,Name,Quantity,Category,URL\nC111,TEST-MCU,My MCU,5,${category},https://www.mouser.com/ProductDetail/test/MCU`,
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
test('refresh fills missing categories in the open editor and library and preserves a later manual choice', async ({
  page,
}) => {
  let requests = 0;
  await page.route('https://www.lcsc.com/**', async (route) => {
    requests++;
    await route.fulfill({
      contentType: 'text/html',
      headers: { 'access-control-allow-origin': '*' },
      body: markup(),
    });
  });
  await createAndImport(page, '');
  await page.getByRole('button', { name: 'Edit My MCU', exact: true }).click();
  await expect(page.getByLabel('Category', { exact: true })).toHaveValue('Other');
  await page.getByRole('button', { name: 'Supplier', exact: true }).click();
  await page.getByRole('button', { name: 'Refresh supplier data', exact: true }).click();
  await expect(
    page.getByRole('dialog').getByText('LCSC · In stock · 2,500 available', { exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Details', exact: true }).click();
  await expect(page.getByLabel('Category', { exact: true })).toHaveValue('Microcontrollers');
  await page.getByLabel('Storage location', { exact: true }).fill('Drawer R1');
  await page.getByRole('button', { name: 'Save component', exact: true }).click();
  const row = page
    .getByRole('row')
    .filter({ has: page.getByRole('button', { name: 'Edit My MCU', exact: true }) });
  await expect(row).toContainText('Microcontrollers');
  await expect(row).toContainText('5 pcs');
  await expect(row).toContainText('Drawer R1');
  await page.getByRole('button', { name: 'Edit My MCU', exact: true }).click();
  await page.getByLabel('Category', { exact: true }).selectOption('Modules');
  await page.getByRole('button', { name: 'Save component', exact: true }).click();
  await page.getByRole('button', { name: 'Supplier updates', exact: true }).click();
  await page.getByRole('button', { name: 'Refresh all', exact: true }).click();
  await expect(page.getByText(/Refresh finished. 1 updated/)).toBeVisible();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(row).toContainText('Modules');
  expect(requests).toBe(2);
});

test('supplier warnings can be accepted, survive identical checks and reopening, and pause until a date without automatic requests', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-10-03T12:00:00'));
  let requests = 0,
    quantity = 0;
  await page.route('https://www.lcsc.com/**', async (route) => {
    requests++;
    await route.fulfill({
      contentType: 'text/html',
      headers: { 'access-control-allow-origin': '*' },
      body: markup('LCSC', quantity).replace(
        'https://schema.org/InStock',
        'https://schema.org/OutOfStock',
      ),
    });
  });
  await createAndImport(page);
  await page.getByRole('button', { name: 'Supplier updates', exact: true }).click();
  await page.getByRole('button', { name: 'Refresh all', exact: true }).click();
  await expect(page.getByText(/Refresh finished. 1 updated/)).toBeVisible();
  const card = page.getByLabel('Supplier data for My MCU', { exact: true });
  await card.getByRole('button', { name: 'Accept warning', exact: true }).click();
  await expect(card.getByText('Warning accepted', { exact: true })).toBeVisible();
  await expect(
    card.getByText('Supplier availability: Out of stock · 0 available.', { exact: true }),
  ).not.toBeVisible();
  await page.getByRole('button', { name: 'Refresh all', exact: true }).click();
  await expect(page.getByText(/Refresh finished. 1 updated/)).toBeVisible();
  await expect(card.getByText('Warning accepted', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.getByRole('button', { name: 'Lock inventory', exact: true }).click();
  await unlock(page);
  await page.getByRole('button', { name: 'Supplier updates', exact: true }).click();
  await expect(card.getByText('Warning accepted', { exact: true })).toBeVisible();
  expect(requests).toBe(2);
  quantity = null;
  await page.getByRole('button', { name: 'Refresh all', exact: true }).click();
  await expect(card.getByRole('button', { name: 'Accept warning', exact: true })).toBeVisible();
  await card.getByLabel('Expected availability date', { exact: true }).fill('2026-10-05');
  await card.getByRole('button', { name: 'Available later', exact: true }).click();
  await expect(
    card.getByText('Expected availability: 2026-10-05 · warning paused', { exact: true }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await card.scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/warnings-mobile.png', fullPage: true });
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.getByRole('button', { name: 'Lock inventory', exact: true }).click();
  await unlock(page);
  await page.getByRole('button', { name: 'Supplier updates', exact: true }).click();
  await expect(
    card.getByText('Expected availability: 2026-10-05 · warning paused', { exact: true }),
  ).toBeVisible();
  await page.clock.setFixedTime(new Date('2026-10-05T00:01:00'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(card.getByText(/Expected availability date reached/)).toBeVisible();
  await expect(card.getByRole('button', { name: 'Accept warning', exact: true })).toBeVisible();
  expect(requests).toBe(3);
});

test('owned-stock acknowledgment and dates control restock reminders while quantities remain unchanged', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-10-03T12:00:00'));
  await createAndImport(page);
  await page.getByRole('button', { name: 'Edit My MCU', exact: true }).click();
  await page.getByRole('button', { name: 'Stock', exact: true }).click();
  await page.getByLabel('Show low-stock warning at or below', { exact: true }).fill('5');
  await page.getByRole('button', { name: 'Accept warning', exact: true }).click();
  await page.getByRole('button', { name: 'Save component', exact: true }).click();
  const row = page
    .getByRole('row')
    .filter({ has: page.getByRole('button', { name: 'Edit My MCU', exact: true }) });
  await expect(row).toContainText('5 pcs');
  await expect(row).toContainText('Warning accepted');
  await page
    .getByRole('button', { name: /Needs restock/ })
    .first()
    .click();
  await expect(page.getByRole('button', { name: 'Edit My MCU', exact: true })).toHaveCount(0);
  await page
    .getByRole('button', { name: /All components/ })
    .first()
    .click();
  await page.getByRole('button', { name: 'Edit My MCU', exact: true }).click();
  await page.getByRole('button', { name: 'Stock', exact: true }).click();
  await expect(
    page.getByRole('dialog').getByText('Warning accepted', { exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Show warning again', exact: true }).click();
  await page.getByLabel('Expected availability date', { exact: true }).fill('2026-10-05');
  await page.getByRole('button', { name: 'Available later', exact: true }).click();
  await page.getByRole('button', { name: 'Save component', exact: true }).click();
  await page.getByRole('button', { name: 'Lock inventory', exact: true }).click();
  await unlock(page);
  await expect(row).toContainText('Expected availability: 2026-10-05');
  await expect(row).toContainText('5 pcs');
  await page
    .getByRole('button', { name: /Needs restock/ })
    .first()
    .click();
  await expect(page.getByRole('button', { name: 'Edit My MCU', exact: true })).toHaveCount(0);
  await page.clock.setFixedTime(new Date('2026-10-05T00:01:00'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(row).toContainText('5 pcs');
  await page.getByRole('button', { name: 'Edit My MCU', exact: true }).click();
  await page.getByRole('button', { name: 'Stock', exact: true }).click();
  await expect(page.getByText(/Expected availability date reached/)).toBeVisible();
  await expect(page.getByLabel('Quantity you own', { exact: true })).toHaveValue('5');
});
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

const imageBytes = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
  'base64',
);
const imageURL = 'https://cdn.example.com/component.png';

test('supplier pictures survive refreshes, editor saves, failures and offline reopening; manual photos stay preferred', async ({
  page,
  context,
}) => {
  let imageRequests = 0,
    productRequests = 0,
    fail = false;
  await page.route('https://www.lcsc.com/**', async (route) => {
    productRequests++;
    await route.fulfill({
      contentType: 'text/html',
      headers: { 'access-control-allow-origin': '*' },
      body: markup('LCSC', 2500, imageURL),
    });
  });
  await page.route(imageURL, async (route) => {
    imageRequests++;
    await route.fulfill({
      status: fail ? 403 : 200,
      contentType: fail ? 'text/html' : 'application/octet-stream',
      headers: { 'access-control-allow-origin': '*' },
      body: fail ? 'Forbidden' : imageBytes,
    });
  });
  await createAndImport(page);
  expect(imageRequests).toBe(0);
  await page.getByRole('button', { name: 'Edit My MCU', exact: true }).click();
  await page.getByRole('button', { name: 'Supplier', exact: true }).click();
  await page.getByRole('button', { name: 'Refresh supplier data', exact: true }).click();
  await expect(
    page.getByRole('dialog').getByText('Product image saved offline', { exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: /^Files & CAD/ }).click();
  await expect(page.locator('.attachment-preview')).toHaveCount(1);
  await expect
    .poll(() => page.locator('.attachment-preview').evaluate((img) => img.naturalWidth))
    .toBe(1);
  await page.getByRole('button', { name: 'Save component', exact: true }).click();
  const thumb = page.getByRole('img', { name: 'Product image for My MCU', exact: true });
  await expect.poll(() => thumb.evaluate((img) => img.naturalWidth)).toBe(1);
  await page.getByRole('button', { name: 'Edit My MCU', exact: true }).click();
  await page.getByRole('button', { name: /^Files & CAD/ }).click();
  await page.locator('input[type=file]').setInputFiles({
    name: 'my-photo.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAADklEQVR4nGP4z8DwH4QBEfcD/ePF9e8AAAAASUVORK5CYII=',
      'base64',
    ),
  });
  await page.getByRole('button', { name: 'Save component', exact: true }).click();
  await expect.poll(() => thumb.evaluate((img) => img.naturalWidth)).toBe(2);
  await page.getByRole('button', { name: 'Supplier updates', exact: true }).click();
  await page.getByRole('button', { name: 'Refresh all', exact: true }).click();
  await expect(page.getByText(/Refresh finished. 1 updated/)).toBeVisible();
  fail = true;
  await page.getByRole('button', { name: 'Refresh all', exact: true }).click();
  const card = page.getByLabel('Supplier data for My MCU', { exact: true });
  await expect(card).toContainText('Image download failed: Download failed (HTTP 403).');
  await expect(card).toContainText('previous image kept');
  await card.getByRole('button', { name: 'Accept warning', exact: true }).click();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.getByRole('button', { name: 'Edit My MCU', exact: true }).click();
  await page.getByRole('button', { name: /^Files & CAD/ }).click();
  await expect(page.locator('.attachment-preview')).toHaveCount(2);
  await expect(page.getByText('my-photo.png', { exact: true })).toBeVisible();
  const manual = page.getByRole('img', { name: 'my-photo.png', exact: true });
  await expect.poll(() => manual.evaluate((img) => img.naturalWidth)).toBe(2);
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await unlock(page);
  await expect.poll(() => thumb.evaluate((img) => img.naturalWidth)).toBe(2);
  expect(imageRequests).toBe(3);
  expect(productRequests).toBe(3);
});

test('product-link imports download a removable image into the editable draft before saving', async ({
  page,
}) => {
  await createAndImport(page);
  await page.route('https://www.digikey.com/**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      headers: { 'access-control-allow-origin': '*' },
      body: markup('DigiKey', 80, { contentUrl: imageURL }),
    }),
  );
  await page.route(imageURL, (route) =>
    route.fulfill({
      contentType: 'image/png',
      headers: { 'access-control-allow-origin': '*' },
      body: imageBytes,
    }),
  );
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page.getByRole('button', { name: 'Supplier link', exact: true }).click();
  await page
    .getByLabel('Product page URL')
    .fill('https://www.digikey.com/en/products/detail/test/MCU/123');
  await page.getByRole('button', { name: 'Fetch editable draft', exact: true }).click();
  await expect(page.getByLabel('Component name *', { exact: true })).toHaveValue('Fetched MCU');
  await page.getByLabel('Component name *', { exact: true }).fill('Reviewed MCU');
  await page.getByRole('button', { name: /^Files & CAD/ }).click();
  await expect(page.getByText(/Image · 0 KB · Pending save/)).toBeVisible();
  await expect
    .poll(() => page.locator('.attachment-preview').evaluate((img) => img.naturalWidth))
    .toBe(1);
  await page.getByRole('button', { name: 'Save component', exact: true }).click();
  await expect
    .poll(() =>
      page
        .getByRole('img', { name: 'Product image for Reviewed MCU' })
        .evaluate((img) => img.naturalWidth),
    )
    .toBe(1);
  await page.getByRole('button', { name: 'Edit Reviewed MCU', exact: true }).click();
  await page.getByRole('button', { name: /^Files & CAD/ }).click();
  await page.getByRole('button', { name: /^Remove Product image / }).click();
  await page.getByRole('button', { name: 'Save component', exact: true }).click();
  await expect(page.getByRole('img', { name: 'Product image for Reviewed MCU' })).toHaveCount(0);
});
