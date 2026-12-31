import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const stock = (page) => page.getByRole('row').filter({ has: button(page, 'Edit RP2040') });
const close = async (page, plain) => {
  await button(page, plain ? 'Close inventory' : 'Lock inventory').click();
  await button(page, plain ? 'Open without password' : 'Unlock inventory').waitFor();
};
async function credentials(page, create = false) {
  await page.getByLabel('Vault username', { exact: true }).fill('test');
  await page
    .getByLabel(create ? 'Choose a password' : 'Vault password', { exact: true })
    .fill('sample-pass-2026');
  if (create) await page.getByLabel('Confirm password', { exact: true }).fill('sample-pass-2026');
}
async function create(page, plain) {
  await page.goto('/');
  if (plain) await page.getByLabel('Protect this inventory with a password').uncheck();
  else await credentials(page, true);
  await page.getByLabel('Include four clearly labeled example components').check();
  await button(page, plain ? 'Create unencrypted inventory' : 'Create encrypted inventory').click();
  await expect(stock(page)).toContainText('12 pcs');
}
async function open(page, plain) {
  if (!plain) await credentials(page);
  await button(page, plain ? 'Open without password' : 'Unlock inventory').click();
}
async function download(page, plain) {
  const event = page.waitForEvent('download');
  await button(page, plain ? 'Save unencrypted inventory' : 'Save encrypted inventory').click();
  return {
    name: 'other.icit',
    mimeType: 'application/octet-stream',
    buffer: await readFile(await (await event).path()),
  };
}

for (const plain of [false, true])
  test(
    'waiting tab loads latest recovery, ' + (plain ? 'plain' : 'protected'),
    async ({ page, context }) => {
      await create(page, plain);
      const other = await context.newPage();
      await other.goto('/');
      await button(other, plain ? 'Open without password' : 'Unlock inventory').waitFor();
      await button(page, 'Add one RP2040').click();
      await expect(stock(page)).toContainText('13 pcs');
      await close(page, plain);
      await open(other, plain);
      await expect(stock(other)).toContainText('13 pcs');
      await close(other, plain);
      await page.reload();
      await open(page, plain);
      await expect(stock(page)).toContainText('13 pcs');
    },
  );

test('cancel replacing a different recovery snapshot keeps the current stock', async ({ page }) => {
  await create(page, true);
  const old = await download(page, true);
  await button(page, 'Add one RP2040').click();
  await close(page, true);
  await page.locator('input[type=file]').setInputFiles(old);
  await expect(page.locator('.file-selection')).toContainText('other.icit');
  const prompt = page.waitForEvent('dialog');
  const click = open(page, true);
  const dialog = await prompt;
  expect(dialog.message()).toContain('different local recovery copy');
  await dialog.dismiss();
  await click;
  await button(page, 'Use local recovery instead').click();
  await open(page, true);
  await expect(stock(page)).toContainText('13 pcs');
});

test('retries local recovery independently from the downloaded copy after a quota failure', async ({
  page,
  browser,
}) => {
  await create(page, false);
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    window.resumeStorage = () => {
      IDBObjectStore.prototype.put = put;
    };
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('Simulated quota exhausted', 'QuotaExceededError');
    };
  });
  await button(page, 'Add one RP2040').click();
  await page.getByText('Save needs attention').waitFor();
  const copy = await download(page, false);
  await expect(page.getByRole('alert')).toContainText('out of date');
  const other = await browser.newPage();
  try {
    await other.goto('/');
    await button(other, 'Open inventory').click();
    await other.locator('input[type=file]').setInputFiles(copy);
    await other.locator('.file-selection').waitFor();
    await open(other, false);
    await expect(stock(other)).toContainText('13 pcs');
  } finally {
    await other.close();
  }
  await page.evaluate(() => window.resumeStorage());
  await download(page, false);
  await close(page, false);
  await open(page, false);
  await expect(stock(page)).toContainText('13 pcs');
});

test('keeps recovery for two independent inventories across reloads and switching back', async ({
  page,
  browser,
}) => {
  await create(page, true);
  const first = await download(page, true);
  await button(page, 'Add one RP2040').click();
  await button(page, 'Add one RP2040').click();
  await expect(stock(page)).toContainText('14 pcs');
  const current = await download(page, true);
  await close(page, true);
  const other = await browser.newPage();
  let copy;
  try {
    await create(other, true);
    await button(other, 'Add one RP2040').click();
    await expect(stock(other)).toContainText('13 pcs');
    copy = await download(other, true);
  } finally {
    await other.close();
  }
  await page.locator('input[type=file]').setInputFiles(copy);
  await expect(page.locator('.file-selection')).toContainText('other.icit');
  page.once('dialog', (d) => d.accept());
  await open(page, true);
  await expect(stock(page)).toContainText('13 pcs');
  await close(page, true);
  // A file for the archived inventory must warn against its own latest version.
  await page.locator('input[type=file]').setInputFiles(first);
  await expect(page.locator('.file-selection')).toContainText('other.icit');
  page.once('dialog', (d) => d.dismiss());
  await open(page, true);
  const event = page.waitForEvent('download');
  await button(page, 'Download unencrypted recovery copy').click();
  expect((await readFile(await (await event).path())).equals(current.buffer)).toBe(true);
  for (const count of [14, 13]) {
    await page.reload();
    const list = page.getByLabel('Local inventories');
    await expect(list.locator('option')).toHaveCount(2);
    await list.selectOption({ index: 1 });
    await open(page, true);
    await expect(stock(page)).toContainText(count + ' pcs');
    await close(page, true);
  }
});
