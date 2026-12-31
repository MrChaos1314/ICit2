import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const field = (page, label) => page.getByLabel(label, { exact: true });
const part = (page) => page.getByRole('row').filter({ has: button(page, 'Edit RP2040') });
const attachment = Buffer.from('ICit2 example document, inventory protection test');
async function security(page) {
  await button(page, 'Sync & export').click();
  await button(page, 'Security').click();
}
async function exportFile(page, mode) {
  const download = page.waitForEvent('download');
  await button(page, 'Save ' + mode + ' inventory').click();
  return readFile(await (await download).path());
}
async function create(page, plain) {
  await page.goto('/');
  await expect(field(page, 'Protect this inventory with a password')).toBeChecked();
  if (plain) await field(page, 'Protect this inventory with a password').uncheck();
  else {
    await field(page, 'Vault username').fill('owner');
    await field(page, 'Choose a password').fill('protected-before');
    await field(page, 'Confirm password').fill('protected-before');
  }
  await field(page, 'Include four clearly labeled example components').check();
  await button(page, plain ? 'Create unencrypted inventory' : 'Create encrypted inventory').click();
  await expect(part(page)).toContainText('12 pcs');
}
async function enable(page) {
  await field(page, 'New vault username').fill('owner');
  await field(page, 'New password (12+ characters)').fill('protected-after');
  await field(page, 'Confirm new password').fill('protected-after');
  await button(page, 'Enable password protection').click();
  await expect(page.getByText(/Password protection enabled/)).toBeVisible();
}
test('requires current credentials to remove protection, preserves attachments, and can re-enable it', async ({
  page,
}) => {
  await create(page, false);
  await button(page, 'Edit RP2040').click();
  await page.getByRole('button', { name: /^Files & CAD/ }).click();
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'demo.txt', mimeType: 'text/plain', buffer: attachment });
  await button(page, 'Save component').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const original = await exportFile(page, 'encrypted');
  await security(page);
  await button(page, 'Remove password').click();
  await button(page, 'Cancel').click();
  await button(page, 'Remove password').click();
  await field(page, 'Current vault username').fill('owner');
  await field(page, 'Current password').fill('wrong');
  await button(page, 'Remove password and save').click();
  await expect(page.getByRole('alert')).toContainText('Unable to unlock');
  await expect(field(page, 'Current password')).toHaveValue('');
  await button(page, 'Done').click();
  expect((await exportFile(page, 'encrypted')).equals(original)).toBe(true);

  await security(page);
  await button(page, 'Remove password').click();
  await field(page, 'Current vault username').fill('owner');
  await field(page, 'Current password').fill('protected-before');
  await page.screenshot({ path: 'test-results/password-removal.png' });
  await button(page, 'Remove password and save').click();
  await expect(page.getByText(/Password removed/)).toBeVisible();
  await button(page, 'Done').click();
  await button(page, 'Add one RP2040').click();
  const plain = await exportFile(page, 'unencrypted');
  expect(plain.subarray(0, 8).toString()).toBe('ICIT2PL1');
  expect(plain.includes(attachment)).toBe(true);
  expect(plain.includes(Buffer.from('protected-before'))).toBe(false);
  await page.reload();
  await expect(field(page, 'Vault password')).toHaveCount(0);
  await button(page, 'Open without password').click();
  await expect(part(page)).toContainText('13 pcs');
  await security(page);
  await enable(page);
  await button(page, 'Done').click();
  const encrypted = await exportFile(page, 'encrypted');
  expect(encrypted.subarray(0, 8).toString()).toBe('ICIT2DB1');
  expect(encrypted.includes(attachment)).toBe(false);
  await button(page, 'Lock inventory').click();
  await field(page, 'Vault username').fill('owner');
  await field(page, 'Vault password').fill('protected-before');
  await button(page, 'Unlock inventory').click();
  await expect(page.getByRole('alert')).toContainText('Unable to unlock');
  await field(page, 'Vault password').fill('protected-after');
  await button(page, 'Unlock inventory').click();
  await expect(part(page)).toContainText('13 pcs');
  await button(page, 'Edit RP2040').click();
  await page.getByRole('button', { name: /^Files & CAD/ }).click();
  await expect(page.getByText('demo.txt', { exact: true })).toBeVisible();
});

test('opens, compares and merges a password-free file while keeping the active file protected', async ({
  page,
}) => {
  await create(page, true);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByText('Unencrypted', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.setViewportSize({ width: 1440, height: 1000 });
  const initial = await exportFile(page, 'unencrypted');
  await button(page, 'Add one RP2040').click();
  const incoming = {
    name: 'other.icit',
    mimeType: 'application/octet-stream',
    buffer: await exportFile(page, 'unencrypted'),
  };
  await button(page, 'Close inventory').click();
  await page.locator('input[type=file]').setInputFiles({ ...incoming, buffer: initial });
  await expect(page.getByText('inventory.icit', { exact: true })).toHaveCount(0);
  await expect(page.locator('.file-selection')).toContainText('other.icit');
  page.once('dialog', (dialog) => dialog.accept());
  await button(page, 'Open without password').click();
  await expect(part(page)).toContainText('12 pcs');
  await security(page);
  await enable(page);
  await button(page, 'Done').click();
  const protectedFile = await exportFile(page, 'encrypted');
  await button(page, 'Compare inventories').click();
  await field(page, 'Other inventory (.icit)').setInputFiles(incoming);
  await expect(page.getByText(/This file is unencrypted/)).toBeVisible();
  await expect(page.getByLabel('Other file password')).toHaveCount(0);
  await button(page, 'Open for comparison').click();
  await expect(page.locator('.comparison-table')).toContainText('13 pcs');
  await button(page, 'Close dialog').click();
  expect((await exportFile(page, 'encrypted')).equals(protectedFile)).toBe(true);
  await button(page, 'Sync & export').click();
  await button(page, 'Merge a copy').click();
  await page.locator('input[type=file]').setInputFiles(incoming);
  await button(page, 'Open & compare').click();
  await button(page, 'Apply reviewed merge').click();
  await expect(page.getByText(/Copies merged and encrypted/)).toBeVisible();
  await button(page, 'Done').click();
  await expect(part(page)).toContainText('13 pcs');
  await button(page, 'Lock inventory').click();
  await expect(field(page, 'Vault password')).toBeVisible();
});

test('refreshes stale merge choices when local preferences change during review', async ({
  page,
  browser,
}) => {
  await create(page, true);
  const original = await exportFile(page, 'unencrypted');
  const other = await browser.newPage();
  let incoming;
  try {
    await other.goto('/');
    await button(other, 'Open inventory').click();
    await other
      .locator('input[type=file]')
      .setInputFiles({
        name: 'initial.icit',
        mimeType: 'application/octet-stream',
        buffer: original,
      });
    await button(other, 'Open without password').click();
    await button(other, 'Close inventory').waitFor();
    await button(other, 'Switch to dark mode').click();
    await button(other, 'Switch to light mode').waitFor();
    incoming = await exportFile(other, 'unencrypted');
  } finally {
    await other.close();
  }
  await button(page, 'Sync & export').click();
  await button(page, 'Merge a copy').click();
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'edited.icit', mimeType: 'application/octet-stream', buffer: incoming });
  await button(page, 'Open & compare').click();
  await expect(page.getByText(/1 automatic updates/)).toBeVisible();
  await button(page, 'Security').click();
  const minutes = page.getByLabel('Close after inactivity');
  await minutes.selectOption('5');
  await button(page, 'Merge a copy').click();
  await button(page, 'Apply reviewed merge').click();
  await expect(page.getByText(/Inventory changed since review/)).toBeVisible();
  await expect(page.getByText(/0 automatic updates.*1 records/)).toBeVisible();
  await expect(button(page, 'Apply reviewed merge')).toBeDisabled();
  await page.getByRole('radio', { name: /This device/ }).check();
  await button(page, 'Apply reviewed merge').click();
  await expect(page.getByText(/Copies merged/)).toBeVisible();
  await button(page, 'Security').click();
  await expect(minutes).toHaveValue('5');
});
