import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

async function create(page) {
  await page.goto('/');
  await page.getByLabel('Vault username', { exact: true }).fill('preferences-user');
  await page.getByLabel('Choose a password', { exact: true }).fill('preferences-password-123');
  await page.getByLabel('Confirm password', { exact: true }).fill('preferences-password-123');
  await page.getByLabel('Include four clearly labeled example components').check();
  await page.getByRole('button', { name: 'Create encrypted inventory' }).click();
  await page.getByRole('button', { name: 'Edit RP2040', exact: true }).click();
  await page.getByRole('combobox', { name: 'Supplier', exact: true }).selectOption('LCSC');
  await page.getByLabel('Supplier part number', { exact: true }).fill('C2040');
  await page.getByRole('button', { name: 'Save component', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}
async function unlock(page) {
  await page.getByLabel('Vault username', { exact: true }).fill('preferences-user');
  await page.getByLabel('Vault password', { exact: true }).fill('preferences-password-123');
  await page.getByRole('button', { name: 'Unlock inventory', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Edit RP2040', exact: true })).toBeVisible();
}
async function openCopy(page, bytes) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Open inventory', exact: true }).click();
  await page.locator('input[type=file]').setInputFiles({
    name: 'shared.icit',
    mimeType: 'application/octet-stream',
    buffer: bytes,
  });
  await unlock(page);
}
async function exported(page) {
  const event = page.waitForEvent('download');
  await page.getByLabel('Save encrypted inventory').click();
  return readFile(await (await event).path());
}
async function lockMinutes(page, minutes) {
  await page.getByRole('button', { name: 'Sync & export', exact: true }).click();
  await page.getByRole('button', { name: 'Security', exact: true }).click();
  await page.getByLabel('Lock after inactivity').selectOption(String(minutes));
  await page.getByRole('button', { name: 'Done', exact: true }).click();
}
async function supplierPreference(page) {
  await page.getByRole('button', { name: 'Supplier updates', exact: true }).click();
  await page.getByLabel('Provider to refresh').selectOption('LCSC');
  await page.getByLabel('Refresh once when I open this inventory').check();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
}
async function trackSupplier(page) {
  let requests = 0;
  await page.route('https://www.lcsc.com/**', async (route) => {
    requests++;
    await route.fulfill({
      contentType: 'text/html',
      headers: { 'access-control-allow-origin': '*' },
      body: '<script type="application/ld+json">{"@type":"Product","name":"RP2040","mpn":"RP2040","sku":"C2040","offers":{"availability":"https://schema.org/InStock","inventoryLevel":99}}</script>',
    });
  });
  return () => requests;
}

test('encrypted transfer restores every preference despite conflicting or unavailable local storage', async ({
  page,
  browser,
}) => {
  const sourceRequests = await trackSupplier(page);
  await create(page);
  // Preference edits must still save into the vault if the optional local cache fails.
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('Storage blocked', 'SecurityError');
    };
  });
  await page.getByRole('button', { name: 'Switch to dark mode', exact: true }).click();
  await lockMinutes(page, 5);
  await supplierPreference(page);
  for (const name of ['Categories', 'My workbench LOCAL', 'Library tools'])
    await page.getByRole('button', { name, exact: true }).click();
  const bytes = await exported(page);
  expect(sourceRequests()).toBe(0);

  const context = await browser.newContext();
  try {
    await context.addInitScript(() => {
      localStorage.setItem('icit2-theme', 'light');
      localStorage.setItem('icit2-lock-minutes', '30');
      localStorage.setItem('icit2-supplier-refresh', '{"onOpen":false,"provider":"Mouser"}');
      for (const id of ['workbench', 'categories', 'tools'])
        localStorage.setItem(`icit2-nav-${id}`, 'expanded');
    });
    const other = await context.newPage();
    const requests = await trackSupplier(other);
    await openCopy(other, bytes);
    await expect(other.locator('html')).toHaveAttribute('data-theme', 'dark');
    for (const name of ['Categories', 'My workbench LOCAL', 'Library tools'])
      await expect(other.getByRole('button', { name, exact: true })).toHaveAttribute(
        'aria-expanded',
        'false',
      );
    await other.getByRole('button', { name: 'Library tools', exact: true }).click();
    await other.getByRole('button', { name: 'Supplier updates', exact: true }).click();
    await expect(other.getByLabel('Provider to refresh')).toHaveValue('LCSC');
    await expect(other.getByLabel('Refresh once when I open this inventory')).toBeChecked();
    await expect(other.getByText(/Refresh finished. 1 updated/)).toBeVisible();
    expect(requests()).toBe(1);
    await other.getByRole('button', { name: 'Done', exact: true }).click();
    await other.getByRole('button', { name: 'Sync & export', exact: true }).click();
    await other.getByRole('button', { name: 'Security', exact: true }).click();
    await expect(other.getByLabel('Lock after inactivity')).toHaveValue('5');
    await other.getByRole('button', { name: 'Done', exact: true }).click();
    await other.getByRole('button', { name: 'Lock inventory', exact: true }).click();
    await other.reload();
    await expect(other.locator('html')).toHaveAttribute('data-theme', 'light');
    await unlock(other);
    await expect(other.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(other.getByRole('button', { name: 'Categories', exact: true })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    await other.getByRole('button', { name: 'Supplier updates', exact: true }).click();
    await expect(other.getByText(/Refresh finished. 1 updated/)).toBeVisible();
    expect(requests()).toBe(2);
  } finally {
    await context.close();
  }
});

test('reviewed preference conflicts apply immediately, persist, and refresh only at the next unlock', async ({
  page,
  browser,
}) => {
  const requests = await trackSupplier(page);
  await create(page);
  const original = await exported(page);
  const context = await browser.newContext();
  try {
    const other = await context.newPage();
    await openCopy(other, original);
    await other.getByRole('button', { name: 'Switch to dark mode', exact: true }).click();
    await other.getByRole('button', { name: 'Categories', exact: true }).click();
    await lockMinutes(other, 30);
    await supplierPreference(other);
    const incoming = await exported(other);
    await lockMinutes(page, 5);
    await page.getByRole('button', { name: 'Sync & export', exact: true }).click();
    await page.getByRole('button', { name: 'Merge a copy', exact: true }).click();
    await page.locator('input[type=file]').setInputFiles({
      name: 'incoming.icit',
      mimeType: 'application/octet-stream',
      buffer: incoming,
    });
    await page.getByLabel('Incoming vault username').fill('preferences-user');
    await page.getByLabel('Incoming vault password').fill('preferences-password-123');
    await page.getByRole('button', { name: 'Unlock & compare' }).click();
    await expect(page.getByText(/1 records need your choice/)).toBeVisible();
    const conflict = page.locator('.conflict-card').filter({ hasText: 'Inventory preferences' });
    await expect(conflict).toContainText('lock after 5 minutes');
    await expect(conflict).toContainText('Dark theme · lock after 30 minutes');
    await expect(page.getByRole('button', { name: 'Apply reviewed merge' })).toBeDisabled();
    await conflict.getByRole('radio', { name: /Incoming copy/ }).check();
    await page.getByRole('button', { name: 'Apply reviewed merge' }).click();
    await expect(page.getByText(/Copies merged and encrypted/)).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByRole('button', { name: 'Security', exact: true }).click();
    await expect(page.getByLabel('Lock after inactivity')).toHaveValue('30');
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Categories', exact: true })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    await page.getByRole('button', { name: 'Supplier updates', exact: true }).click();
    await expect(page.getByLabel('Refresh once when I open this inventory')).toBeChecked();
    await expect(page.getByLabel('Provider to refresh')).toHaveValue('LCSC');
    expect(requests()).toBe(0);
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await page.getByRole('button', { name: 'Lock inventory', exact: true }).click();
    await page.reload();
    await unlock(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByRole('button', { name: 'Supplier updates', exact: true }).click();
    await expect(page.getByText(/Refresh finished. 1 updated/)).toBeVisible();
    expect(requests()).toBe(1);
  } finally {
    await context.close();
  }
});
