import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

async function createVault(page, examples = false) {
  await page.goto('/');
  await page.getByLabel('Vault username', { exact: true }).fill('test-user');
  await page.getByLabel('Choose a password', { exact: true }).fill('test-passphrase-123');
  await page.getByLabel('Confirm password', { exact: true }).fill('test-passphrase-123');
  if (examples) await page.getByLabel('Include four clearly labeled example components').check();
  await page.getByRole('button', { name: 'Create encrypted inventory' }).click();
  await expect(page.getByRole('heading', { name: 'Everything on your bench.' })).toBeVisible();
}

test('another tab cannot overwrite the active recovery session', async ({ page, context }) => {
  await createVault(page, true);
  const other = await context.newPage();
  await other.goto('/');
  await expect(other.getByRole('heading', { name: 'Open your component library.' })).toBeVisible();
  await other.getByLabel('Vault username', { exact: true }).fill('test-user');
  await other.getByLabel('Vault password', { exact: true }).fill('test-passphrase-123');
  await other.getByRole('button', { name: 'Unlock inventory' }).click();
  await expect(other.getByRole('alert')).toContainText('already unlocked in another');
  await page.getByRole('button', { name: 'Lock inventory', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Open your component library.' })).toBeVisible();
  await other.getByRole('button', { name: 'Unlock inventory' }).click();
  await expect(other.getByRole('button', { name: 'Edit RP2040' })).toBeVisible();
});
test('create, add stock/ratings/files, search, export, lock and reopen offline', async ({
  page,
  context,
}) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await createVault(page);
  await page.getByRole('button', { name: 'Add component', exact: true }).click();
  await page.getByLabel('Component name *', { exact: true }).fill('SMBJ5.0A');
  await expect(page.getByLabel('Storage location', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Stock', exact: true }).click();
  await page.getByRole('button', { name: 'A few', exact: true }).click();
  await page.getByRole('button', { name: 'Attributes', exact: true }).click();
  await page.getByRole('button', { name: 'Add attribute', exact: true }).click();
  await page.getByLabel('Attribute 1 name', { exact: true }).fill('Clamping voltage');
  await page.getByLabel('Attribute 1 value', { exact: true }).fill('9.2 V');
  await page.getByRole('button', { name: /^Files & CAD/ }).click();
  await page.locator('input[type=file]').setInputFiles({
    name: 'test.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\nICit2 test datasheet'),
  });
  await page.getByRole('button', { name: 'Save component', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByLabel('Search components').fill('clampng');
  await expect(page.getByRole('button', { name: 'Edit SMBJ5.0A' })).toBeVisible();
  await page.getByRole('button', { name: 'Edit SMBJ5.0A' }).click();
  await page.getByRole('button', { name: /^Files & CAD/ }).click();
  await expect(page.getByText('test.pdf', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Close dialog' }).click();
  const downloaded = page.waitForEvent('download');
  await page.getByLabel('Save encrypted inventory').click();
  const download = await downloaded;
  expect(download.suggestedFilename()).toBe('inventory.icit');
  await page.getByRole('button', { name: 'Lock inventory', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Open your component library.' })).toBeVisible();
  await page.getByLabel('Vault username', { exact: true }).fill('test-user');
  await page.getByLabel('Vault password', { exact: true }).fill('wrong');
  await page.getByRole('button', { name: 'Unlock inventory' }).click();
  await expect(page.getByRole('alert')).toContainText('Unable to unlock');
  await page.getByLabel('Vault password', { exact: true }).fill('test-passphrase-123');
  await page.getByRole('button', { name: 'Unlock inventory' }).click();
  await expect(page.getByRole('button', { name: 'Edit SMBJ5.0A' })).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await page.getByLabel('Vault username', { exact: true }).fill('test-user');
  await page.getByLabel('Vault password', { exact: true }).fill('test-passphrase-123');
  await page.getByRole('button', { name: 'Unlock inventory' }).click();
  await expect(page.getByRole('button', { name: 'Edit SMBJ5.0A' })).toBeVisible();
  expect(errors).toEqual([]);
});
test('spreadsheet import, presets, and responsive inventory', async ({ page }) => {
  await createVault(page, true);
  await page.screenshot({ path: 'test-results/workbench-desktop.png', fullPage: true });
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page.locator('input[type=file]').setInputFiles({
    name: 'lcsc.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'Manufacturer Part Number,Manufacturer,LCSC Part #,Package,Quantity\nTEST123,Test,C123456,SOIC-8,20\n',
    ),
  });
  await page.getByRole('button', { name: 'Preview import', exact: true }).click();
  await expect(page.getByText(/1 selected/)).toBeVisible();
  await page.getByRole('button', { name: 'Import selected parts' }).click();
  await expect(page.getByRole('button', { name: 'Edit TEST123' })).toBeVisible();
  await page.getByRole('button', { name: 'Add one TEST123' }).click();
  await expect(
    page.getByRole('row').filter({ has: page.getByRole('button', { name: 'Edit TEST123' }) }),
  ).toContainText('21 pcs');
  await page.getByRole('button', { name: 'Presets', exact: true }).click();
  await expect(page.getByText('TVS / protection diode', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Close dialog' }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'test-results/workbench-mobile.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page
    .getByRole('button', { name: /Needs restock/ })
    .first()
    .click();
  await expect(page.getByRole('heading', { name: 'Needs restock' })).toBeVisible();
});

test('two devices exchange one vault and review a concurrent stock conflict', async ({
  page,
  browser,
}) => {
  await createVault(page, true);
  let event = page.waitForEvent('download');
  await page.getByLabel('Save encrypted inventory').click();
  const original = await readFile(await (await event).path());
  const otherContext = await browser.newContext();
  const other = await otherContext.newPage();
  try {
    await other.goto('http://127.0.0.1:4173/');
    await other.getByRole('button', { name: 'Open inventory', exact: true }).click();
    await other.locator('input[type=file]').setInputFiles({
      name: 'shared.icit',
      mimeType: 'application/octet-stream',
      buffer: original,
    });
    await other.getByLabel('Vault username', { exact: true }).fill('test-user');
    await other.getByLabel('Vault password', { exact: true }).fill('test-passphrase-123');
    await other.getByRole('button', { name: 'Unlock inventory' }).click();
    await expect(other.getByRole('button', { name: 'Edit RP2040' })).toBeVisible();
    await page.getByRole('button', { name: 'Use one RP2040' }).click();
    await other.getByRole('button', { name: 'Add one RP2040' }).click();
    await expect(other.getByRole('button', { name: 'Add one RP2040' })).toBeEnabled();
    event = other.waitForEvent('download');
    await other.getByLabel('Save encrypted inventory').click();
    const incoming = await readFile(await (await event).path());
    await page.getByRole('button', { name: 'Sync & export', exact: true }).click();
    await page.getByRole('button', { name: 'Merge a copy', exact: true }).click();
    await page.locator('input[type=file]').setInputFiles({
      name: 'incoming.icit',
      mimeType: 'application/octet-stream',
      buffer: incoming,
    });
    await page.getByLabel('Incoming vault username').fill('test-user');
    await page.getByLabel('Incoming vault password').fill('test-passphrase-123');
    await page.getByRole('button', { name: 'Unlock & compare' }).click();
    await expect(page.getByText(/1 records need your choice/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Apply reviewed merge' })).toBeDisabled();
    await page.getByRole('radio', { name: /Incoming copy/ }).check();
    await page.getByRole('button', { name: 'Apply reviewed merge' }).click();
    await expect(page.getByText(/Copies merged and encrypted/)).toBeVisible();
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(
      page.getByRole('row').filter({ has: page.getByRole('button', { name: 'Edit RP2040' }) }),
    ).toContainText('13 pcs');
  } finally {
    await otherContext.close();
  }
});

test('saved supplier HTML produces an editable draft and credentials can be changed', async ({
  page,
}) => {
  await createVault(page);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page.getByRole('button', { name: 'Supplier link', exact: true }).click();
  await page.getByLabel('Product page URL').fill('https://www.lcsc.com/product-detail/C1234.html');
  await page.locator('input[type=file]').setInputFiles({
    name: 'product.html',
    mimeType: 'text/html',
    buffer: Buffer.from(
      '<script type="application/ld+json">{"@type":"Product","name":"Test MCU","mpn":"MCU123","brand":{"name":"Test"},"category":"Embedded Processors & Controllers/Microcontrollers (MCU/MPU/SOC)"}</script>',
    ),
  });
  await expect(page.getByLabel('Component name *', { exact: true })).toHaveValue('Test MCU');
  await expect(page.getByLabel('Category', { exact: true })).toHaveValue('Microcontrollers');
  await expect(page.getByText(/Supplier: Embedded Processors/)).toBeVisible();
  await page.getByLabel('Category', { exact: true }).selectOption('Modules');
  await page.getByLabel('Component name *', { exact: true }).fill('My reviewed MCU');
  await page.getByRole('button', { name: 'Save component', exact: true }).click();
  await page.getByRole('button', { name: 'Sync & export', exact: true }).click();
  await page.getByRole('button', { name: 'Security', exact: true }).click();
  await page.getByLabel('New vault username').fill('new-user');
  await page
    .getByLabel('New password (12+ characters)', { exact: true })
    .fill('new-passphrase-456');
  await page.getByLabel('Confirm new password').fill('new-passphrase-456');
  await page.getByRole('button', { name: 'Update encryption' }).click();
  await expect(page.getByText(/Credentials changed/)).toBeVisible();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.getByRole('button', { name: 'Lock inventory', exact: true }).click();
  await page.getByLabel('Vault username', { exact: true }).fill('new-user');
  await page.getByLabel('Vault password', { exact: true }).fill('new-passphrase-456');
  await page.getByRole('button', { name: 'Unlock inventory' }).click();
  await expect(page.getByRole('button', { name: 'Edit My reviewed MCU' })).toBeVisible();
  await page.getByRole('button', { name: 'Edit My reviewed MCU' }).click();
  await expect(page.getByLabel('Category', { exact: true })).toHaveValue('Modules');
  await page.getByRole('button', { name: 'Attributes', exact: true }).click();
  await expect(page.getByLabel('Attribute 1 value', { exact: true })).toHaveValue(
    'Embedded Processors & Controllers/Microcontrollers (MCU/MPU/SOC)',
  );
});

test('LCSC order categories can be fetched, reviewed, and corrected without changing owned quantities', async ({
  page,
}) => {
  await createVault(page);
  await page.route('https://www.lcsc.com/product-detail/*', async (route) => {
    if (route.request().url().includes('C333'))
      return route.fulfill({ status: 403, body: 'Blocked' });
    const good = route.request().url().includes('C111');
    await route.fulfill({
      status: 200,
      contentType: 'text/html',
      headers: { 'access-control-allow-origin': '*' },
      body: `<script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name: 'Fetched part', mpn: good ? 'TEST-MCU' : 'DIFFERENT-PART', sku: good ? 'C111' : 'C222', category: 'Embedded/Microcontrollers', offers: { inventoryLevel: 9999 } })}</script>`,
    });
  });
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page.locator('input[type=file]').setInputFiles({
    name: 'lcsc-order.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'LCSC Part Number,Manufacture Part Number,Manufacturer,Package,Description,Quantity,Unit Price(€)\nC111,TEST-MCU,Example,QFN,10µA MCU,10,1.00\nC222,TEST-CAP,Example,0603,Capacitor,6,0.10\nC333,TEST-RES,Example,0603,Resistor,3,0.01',
    ),
  });
  await page.getByRole('button', { name: 'Preview import', exact: true }).click();
  await expect(page.getByLabel('Row 2 category')).toHaveValue('Other');
  await page.getByRole('button', { name: 'Fetch categories for selected rows' }).click();
  await expect(page.getByText(/1 categories fetched from 3 checked rows/)).toBeVisible();
  await expect(page.getByLabel('Row 2 category')).toHaveValue('Microcontrollers');
  await expect(page.getByLabel('Row 2 quantity')).toHaveValue('10');
  await expect(page.getByLabel('Row 3 category')).toHaveValue('Other');
  await expect(page.getByText(/fetched part number could not be verified/)).toBeVisible();
  await expect(page.getByText(/HTTP 403/)).toBeVisible();
  await page.getByLabel('Row 3 category').selectOption('Capacitors');
  await page.getByLabel('Row 4 category').selectOption('Resistors');
  await page.getByRole('button', { name: 'Import selected parts' }).click();
  await expect(
    page.getByRole('row').filter({ has: page.getByRole('button', { name: 'Edit TEST-MCU' }) }),
  ).toContainText('10 pcs');
  await page.getByRole('button', { name: 'Edit TEST-MCU' }).click();
  await expect(page.getByLabel('Category', { exact: true })).toHaveValue('Microcontrollers');
  await page.getByRole('button', { name: 'Attributes', exact: true }).click();
  await expect(page.getByLabel('Attribute 1 name', { exact: true })).toHaveValue('Unit Price(€)');
  await expect(page.getByLabel('Attribute 2 value', { exact: true })).toHaveValue(
    'Embedded/Microcontrollers',
  );
});

test('shortcuts stay in dialogs and editor save submits the current draft', async ({ page }) => {
  await createVault(page, true);
  const downloads = [];
  page.on('download', (file) => downloads.push(file));
  const button = (name) => page.getByRole('button', { name, exact: true });
  await button('Edit RP2040').click();
  const field = page.getByLabel('Component name *', { exact: true });
  await field.fill('Updated controller');
  await page.keyboard.press('Control+k');
  await expect(field).toBeFocused();
  await page.keyboard.press('Control+s');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(button('Edit Updated controller')).toBeVisible();
  await button('Import').click();
  for (const key of ['Control+k', 'Control+s', 'Meta+s', 'Meta+k']) {
    await page.keyboard.press(key);
    await expect(page.getByRole('dialog').locator(':focus')).toHaveCount(1);
  }
  await button('Cancel').click();
  expect(downloads).toHaveLength(0);
  await page.keyboard.press('Control+k');
  await expect(page.getByLabel('Search components')).toBeFocused();
  const event = page.waitForEvent('download');
  await page.keyboard.press('Control+s');
  await event;
  expect(downloads).toHaveLength(1);
  await button('Lock inventory').click();
  await page.getByLabel('Vault username', { exact: true }).fill('test-user');
  await page.getByLabel('Vault password', { exact: true }).fill('test-passphrase-123');
  await button('Unlock inventory').click();
  await expect(button('Edit Updated controller')).toBeVisible();
});
