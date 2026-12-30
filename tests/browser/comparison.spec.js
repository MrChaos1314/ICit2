import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

async function create(page, username) {
  await page.goto('http://127.0.0.1:4173/');
  await page.getByLabel('Vault username', { exact: true }).fill(username);
  await page.getByLabel('Choose a password', { exact: true }).fill(`${username}-passphrase`);
  await page.getByLabel('Confirm password', { exact: true }).fill(`${username}-passphrase`);
  await page.getByLabel('Include four clearly labeled example components').check();
  await page.getByRole('button', { name: 'Create encrypted inventory' }).click();
  await expect(page.getByRole('button', { name: 'Edit RP2040' })).toBeVisible();
}
async function recovery(page) {
  return page.evaluate(async () => {
    const db = await new Promise((resolve) => {
      const request = indexedDB.open('icit2-encrypted-cache');
      request.onsuccess = () => resolve(request.result);
    });
    const value = await new Promise((resolve) => {
      const request = db.transaction('vaults').objectStore('vaults').get('current');
      request.onsuccess = () => resolve(request.result);
    });
    db.close();
    return { name: value.name, savedAt: value.savedAt, bytes: Array.from(value.bytes) };
  });
}

test('compares independent encrypted inventories and project totals without changing recovery or stock', async ({
  page,
  browser,
}) => {
  const errors = [],
    external = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith('http://127.0.0.1:4173/'))
      external.push(r.url());
  });
  const context = await browser.newContext();
  let bytes;
  try {
    const other = await context.newPage();
    await create(other, 'friend');
    await other.getByRole('button', { name: 'Use one RP2040' }).click();
    await expect(other.getByRole('button', { name: 'Use one RP2040' })).toBeEnabled();
    await other.getByRole('button', { name: 'Add component', exact: true }).click();
    await other.getByLabel('Component name *', { exact: true }).fill('Friend-only part');
    await other.getByRole('button', { name: 'Save component', exact: true }).click();
    await expect(other.getByRole('dialog')).toHaveCount(0);
    const event = other.waitForEvent('download');
    await other.getByLabel('Save encrypted inventory').click();
    bytes = await readFile(await (await event).path());
  } finally {
    await context.close();
  }
  await create(page, 'owner');
  await page.getByRole('button', { name: 'Project BOMs', exact: true }).click();
  await page.locator('input[type=file]').setInputFiles({
    name: 'Shared board.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'Reference,Value,MPN,Quantity,DNP\nU1-U6,MCU,RP2040,6,\nU7-U12,MCU,RP2040,6,\nU13,Excluded,MISSING,1,DNP',
    ),
  });
  await page.getByRole('button', { name: 'Match inventory', exact: true }).click();
  await page.getByLabel('Project name', { exact: true }).fill('Shared board');
  await page.getByRole('button', { name: 'Save project', exact: true }).click();
  await expect(page.getByText('BOM project saved. No stock was deducted.')).toBeVisible();
  await page.getByRole('button', { name: 'Close dialog' }).click();
  const before = await recovery(page);
  await page.getByRole('button', { name: 'Compare inventories', exact: true }).click();
  await page
    .getByLabel('Other inventory (.icit)', { exact: true })
    .setInputFiles({ name: 'friend.icit', mimeType: 'application/octet-stream', buffer: bytes });
  await page.getByLabel('Other file username').fill('friend');
  await page.getByLabel('Other file password').fill('wrong');
  await page.getByRole('button', { name: 'Open for comparison', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Unable to unlock');
  await expect(page.getByLabel('Other file password')).toHaveValue('');
  await page.getByLabel('Other file password').fill('friend-passphrase');
  await page.getByRole('button', { name: 'Open for comparison', exact: true }).click();
  const table = page.locator('.comparison-table');
  await expect(table.locator('tbody tr')).toHaveCount(7);
  const mcu = table.getByRole('row').filter({ hasText: 'RP2040' });
  await expect(mcu).toContainText('12 pcs');
  await expect(mcu).toContainText('11 pcs');
  await expect(mcu).toContainText('Matching identifiers');
  await page.getByLabel('Show comparison rows').selectOption('other');
  await expect(table.locator('tbody tr')).toHaveCount(3);
  await expect(table).toContainText('Friend-only part');
  await page.getByLabel('Show comparison rows').selectOption('all');
  await page.getByLabel('Search comparison').fill('RP2040');
  await expect(table.locator('tbody tr')).toHaveCount(1);
  await page.getByLabel('Search comparison').fill('');
  await page.screenshot({ path: 'test-results/comparison-desktop.png', fullPage: true });
  await page.getByRole('button', { name: 'Project availability', exact: true }).click();
  await page.getByLabel('Saved project').selectOption({ label: 'Shared board' });
  await expect(page.getByText('All included requirements available', { exact: true })).toHaveCount(
    1,
  );
  await expect(table.locator('tbody tr').first()).toContainText(
    'Need 12 across all included lines; have 11; short 1.',
  );
  await expect(table.locator('tbody tr').last()).toContainText('Excluded');
  await page.getByLabel('Build quantity', { exact: true }).fill('2');
  await expect(table.locator('tbody tr').first()).toContainText(
    'Need 24 across all included lines; have 12; short 12.',
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await table.scrollIntoViewIfNeeded();
  await expect(
    table.getByRole('columnheader', { name: 'Other inventory', exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: 'test-results/comparison-mobile.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Close dialog' }).click();
  expect(await recovery(page)).toEqual(before);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole('button', { name: 'Switch to dark mode', exact: true }).click();
  await page.getByRole('button', { name: 'Compare inventories', exact: true }).click();
  await expect(page.locator('.comparison-table')).toHaveCount(0);
  await expect(page.getByLabel('Other file password')).toHaveValue('');
  await page
    .getByLabel('Other inventory (.icit)', { exact: true })
    .setInputFiles({ name: 'friend.icit', mimeType: 'application/octet-stream', buffer: bytes });
  await page.getByLabel('Other file username').fill('friend');
  await page.getByLabel('Other file password').fill('friend-passphrase');
  await page.getByRole('button', { name: 'Open for comparison', exact: true }).click();
  await expect(table.locator('tbody tr')).toHaveCount(7);
  await page.screenshot({ path: 'test-results/comparison-dark.png', fullPage: true });
  await page.getByLabel('Other inventory (.icit)', { exact: true }).setInputFiles({
    name: 'invalid.icit',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('invalid'),
  });
  await expect(table).toHaveCount(0);
  await page.getByLabel('Other file username').fill('friend');
  await page.getByLabel('Other file password').fill('friend-passphrase');
  await page.getByRole('button', { name: 'Open for comparison', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('not a supported');
  await page.getByRole('button', { name: 'Close dialog' }).click();
  await page.getByRole('button', { name: 'Lock inventory', exact: true }).click();
  await page.getByLabel('Vault username', { exact: true }).fill('owner');
  await page.getByLabel('Vault password', { exact: true }).fill('owner-passphrase');
  await page.getByRole('button', { name: 'Unlock inventory', exact: true }).click();
  await expect(
    page
      .getByRole('row')
      .filter({ has: page.getByRole('button', { name: 'Edit RP2040', exact: true }) }),
  ).toContainText('12 pcs');
  await expect(page.getByRole('button', { name: 'Edit Friend-only part' })).toHaveCount(0);
  expect(errors).toEqual([]);
  expect(external).toEqual([]);
});
