import { test, expect } from '@playwright/test';

async function openLibrary(page) {
  await page.goto('/');
  await page.getByLabel('Vault username', { exact: true }).fill('bom-user');
  await page.getByLabel('Choose a password', { exact: true }).fill('bom-passphrase-123');
  await page.getByLabel('Confirm password', { exact: true }).fill('bom-passphrase-123');
  await page.getByLabel('Include four clearly labeled example components').check();
  await page.getByRole('button', { name: 'Create encrypted inventory' }).click();
  await expect(page.getByRole('button', { name: 'Edit RP2040' })).toBeVisible();
}
async function importBom(page, csv, name = 'Controller.csv') {
  await page.getByRole('button', { name: 'Project BOMs', exact: true }).click();
  await page
    .locator('input[type=file]')
    .setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await page.getByRole('button', { name: 'Match inventory', exact: true }).click();
}
const inventoryRow = (page, name) =>
  page
    .getByRole('row')
    .filter({ has: page.getByRole('button', { name: `Edit ${name}`, exact: true }) });

test('BOM preview blocks shortages, aggregates deductions, excludes DNP, and preserves reusable projects and receipts', async ({
  page,
}) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openLibrary(page);
  await importBom(
    page,
    'Reference,Value,MPN,Quantity,DNP\n"U1,U2",MCU,RP2040,2,\nU3,MCU,RP2040,1,\nU4,Not fitted,MISSING,999,DNP',
  );
  await expect(page.getByLabel('Include BOM line 4')).not.toBeChecked();
  await page.getByLabel('Number of boards / builds').fill('5');
  await expect(page.getByText(/Insufficient stock: need 15, have 12/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Preview deduction' })).toBeDisabled();
  await page.getByLabel('Number of boards / builds').fill('2');
  await page.getByRole('button', { name: 'Save project', exact: true }).click();
  await expect(page.getByText('BOM project saved. No stock was deducted.')).toBeVisible();
  await page.getByRole('button', { name: 'Close dialog' }).click();
  await expect(inventoryRow(page, 'RP2040')).toContainText('12 pcs');
  await page.getByRole('button', { name: 'Project BOMs', exact: true }).click();
  await page.getByRole('button', { name: 'Saved projects', exact: true }).click();
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await page.getByLabel('Number of boards / builds').fill('2');
  await page.screenshot({ path: 'test-results/bom-matching.png', fullPage: true });
  await page.getByRole('button', { name: 'Preview deduction' }).click();
  await expect(page.locator('.bom-summary-table tbody tr')).toHaveCount(1);
  await expect(page.locator('.bom-summary-table')).toContainText('12 pcs');
  await expect(page.locator('.bom-summary-table')).toContainText('6 pcs');
  await page.getByRole('button', { name: 'Apply stock deduction' }).click();
  await expect(page.getByText(/6 pieces recorded as used/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Apply stock deduction' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(inventoryRow(page, 'RP2040')).toContainText('6 pcs');
  await page.getByRole('button', { name: 'Lock inventory', exact: true }).click();
  await page.getByLabel('Vault username', { exact: true }).fill('bom-user');
  await page.getByLabel('Vault password', { exact: true }).fill('bom-passphrase-123');
  await page.getByRole('button', { name: 'Unlock inventory' }).click();
  await expect(inventoryRow(page, 'RP2040')).toContainText('6 pcs');
  await page.getByRole('button', { name: 'Project BOMs', exact: true }).click();
  await page.getByRole('button', { name: 'Build history', exact: true }).click();
  await expect(page.getByRole('button', { name: 'View receipt' })).toHaveCount(1);
  await page.getByRole('button', { name: 'View receipt' }).click();
  await expect(page.getByText(/6 pieces recorded as used/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('best-match choices require warning review; approximate stock requires a verified count', async ({
  page,
}) => {
  await openLibrary(page);
  await importBom(
    page,
    'Reference,Value,MPN,Footprint,Quantity\n"U1,U2",NE555 timre,NE55,DIP-8,2',
    'Timer.csv',
  );
  const match = page.getByLabel('Match for BOM line 2', { exact: true });
  await expect(match).toHaveValue('');
  await expect(page.getByText(/Best suggestion: NE555 timer/)).toBeVisible();
  const value = await match
    .locator('option')
    .filter({ hasText: 'NE555 timer' })
    .getAttribute('value');
  await match.selectOption(value);
  await expect(page.getByText(/MPN differs: BOM NE55; inventory NE555/)).toBeVisible();
  await expect(page.getByText(/Possible package mismatch/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Preview deduction' })).toBeDisabled();
  await page.getByLabel('Confirm match for BOM line 2', { exact: true }).check();
  await page.getByLabel('Stock handling for NE555 timer', { exact: true }).selectOption('count');
  await page.getByLabel('Verified count for NE555 timer', { exact: true }).fill('1');
  await expect(page.getByText(/Verified count is insufficient/)).toBeVisible();
  await page.getByLabel('Verified count for NE555 timer', { exact: true }).fill('6');
  await page.getByRole('button', { name: 'Preview deduction' }).click();
  await expect(page.locator('.bom-summary-table')).toContainText('A few');
  await expect(page.locator('.bom-summary-table')).toContainText('4 pcs');
  await page.getByRole('button', { name: 'Apply stock deduction' }).click();
  await expect(page.getByText(/2 pieces recorded as used/)).toBeVisible();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(inventoryRow(page, 'NE555 timer')).toContainText('4 pcs');
});

test('unmatched lines require exclusion and remaining stock levels need physical confirmation on mobile', async ({
  page,
}) => {
  await openLibrary(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Open menu' }).click();
  await importBom(
    page,
    'Reference,Value,MPN,Quantity\nU1,Timer,NE555,1\nU2,Unobtainium,ZZXXXX1234,1',
    'Approximate.csv',
  );
  await expect(page.getByText(/No close match found/)).toBeVisible();
  await page.getByLabel('Include BOM line 3').uncheck();
  await page.getByLabel('Stock handling for NE555 timer', { exact: true }).selectOption('level');
  await page.getByLabel('Remaining level for NE555 timer', { exact: true }).selectOption('Low');
  await expect(page.getByRole('button', { name: 'Preview deduction' })).toBeDisabled();
  await page.getByLabel('Enough stock verified for NE555 timer', { exact: true }).check();
  await expect(page.getByRole('button', { name: 'Preview deduction' })).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/bom-mobile.png', fullPage: true });
  await page.getByRole('button', { name: 'Preview deduction' }).click();
  await page.getByRole('button', { name: 'Apply stock deduction' }).click();
  await expect(page.getByText(/1 pieces recorded as used/)).toBeVisible();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(
    page.getByRole('row', { name: 'NE555 timer Texas Instruments Low approximate level' }),
  ).toBeVisible();
});
