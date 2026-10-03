import { test, expect } from '@playwright/test';

const order =
  'LCSC Part Number,MPN,Name,Quantity,Location\nC111,TEST1,Part A,5,Drawer A\nC222,TEST2,Part B,8,Drawer B';
async function create(page) {
  await page.goto('/');
  await page.getByLabel('Vault username', { exact: true }).fill('care-user');
  await page.getByLabel('Choose a password', { exact: true }).fill('inventory-care-passphrase');
  await page.getByLabel('Confirm password', { exact: true }).fill('inventory-care-passphrase');
  await page.getByRole('button', { name: 'Create encrypted inventory' }).click();
  await expect(page.getByRole('heading', { name: 'Everything on your bench.' })).toBeVisible();
}
async function reopen(page) {
  await page.getByRole('button', { name: 'Lock inventory', exact: true }).click();
  await page.getByLabel('Vault username', { exact: true }).fill('care-user');
  await page.getByLabel('Vault password', { exact: true }).fill('inventory-care-passphrase');
  await page.getByRole('button', { name: 'Unlock inventory', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Everything on your bench.' })).toBeVisible();
}
async function preview(page, text = order, name = 'order.csv') {
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page
    .locator('input[type=file]')
    .setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(text) });
  await page.getByRole('button', { name: 'Preview import', exact: true }).click();
  await expect(page.getByLabel('Row 2 name', { exact: true })).toBeVisible();
}
const row = (page, name) =>
  page
    .getByRole('row')
    .filter({ has: page.getByRole('button', { name: `Edit ${name}`, exact: true }) });

test('partial order imports resume safely, renamed repeats are blocked, and identical new purchases require explicit review', async ({
  page,
}) => {
  await create(page);
  await preview(page);
  await page.getByLabel('Order reference (optional)', { exact: true }).fill('ORDER-A');
  await page.getByLabel('Select row 3', { exact: true }).uncheck();
  await page.getByRole('button', { name: 'Import selected parts', exact: true }).click();
  await expect(row(page, 'Part A')).toContainText('5 pcs');
  await preview(page, order, 'renamed.csv');
  await page.getByLabel('Order reference (optional)', { exact: true }).fill('ORDER-A');
  await expect(page.getByText('Previously imported order or file.', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Select row 2', { exact: true })).toBeDisabled();
  await expect(page.getByLabel('Select row 3', { exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Import selected parts', exact: true }).click();
  await expect(row(page, 'Part B')).toContainText('8 pcs');
  await reopen(page);
  await preview(page, order, 'renamed-again.csv');
  await page
    .getByRole('combobox', { name: 'When a part already exists', exact: true })
    .selectOption('add-stock');
  await page.getByLabel(/I checked these matching parts belong to a new purchase/).check();
  await expect(
    page.getByRole('button', { name: 'Import selected parts', exact: true }),
  ).toBeDisabled();
  await page.getByLabel('Order reference (optional)', { exact: true }).fill('ORDER-B');
  await expect(
    page.getByRole('button', { name: 'Import selected parts', exact: true }),
  ).toBeDisabled();
  await page.getByLabel(/This is a different purchase with identical contents/).check();
  await page.getByLabel(/I checked these matching parts belong to a new purchase/).check();
  await page.getByRole('button', { name: 'Import selected parts', exact: true }).click();
  await expect(row(page, 'Part A')).toContainText('10 pcs');
  await expect(row(page, 'Part B')).toContainText('16 pcs');
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page.getByRole('button', { name: 'Import history', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('ORDER-A');
  await expect(page.getByRole('dialog')).toContainText('ORDER-B');
});

test('old orders can be registered without adding stock', async ({ page }) => {
  await create(page);
  await page.getByRole('button', { name: 'Add component', exact: true }).click();
  await page.getByLabel('Component name *', { exact: true }).fill('Part A');
  await page.getByLabel('Manufacturer part number', { exact: true }).fill('TEST1');
  await page.getByRole('button', { name: 'Stock', exact: true }).click();
  await page.getByRole('button', { name: 'Exact quantity', exact: true }).click();
  await page.getByLabel('Quantity you own', { exact: true }).fill('5');
  await page.getByRole('button', { name: 'Save component', exact: true }).click();
  await preview(page, order.split('\n').slice(0, 2).join('\n'));
  await page.getByRole('button', { name: 'Remember as already imported', exact: true }).click();
  await expect(row(page, 'Part A')).toContainText('5 pcs');
  await preview(page, order.split('\n').slice(0, 2).join('\n'), 'old-order-copy.csv');
  await expect(
    page.getByRole('button', { name: 'Import selected parts', exact: true }),
  ).toBeDisabled();
  await page.getByRole('button', { name: 'Import history', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('Registered without changing stock');
});

test('physical count checklist persists confidence, supports estimates, and returns overdue or changed stock for review', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-10-03T12:00:00'));
  await create(page);
  await preview(page);
  await page.getByRole('button', { name: 'Import selected parts', exact: true }).click();
  await expect(row(page, 'Part A')).toContainText('Unverified count');
  await page.getByRole('button', { name: 'Check physical stock', exact: true }).click();
  await expect(
    page.getByRole('combobox', { name: 'Storage location to check', exact: true }),
  ).toHaveCount(0);
  await expect(page.getByLabel('Count Part B', { exact: true })).toBeVisible();
  await page.getByLabel('Counted quantity for Part A', { exact: true }).fill('7');
  await page.getByRole('button', { name: 'Save check for Part A', exact: true }).click();
  await expect(page.getByLabel('Count Part A', { exact: true })).toHaveCount(0);
  await expect(page.getByLabel('Count Part B', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(row(page, 'Part A')).toContainText('7 pcs');
  await expect(row(page, 'Part A')).toContainText('Verified count');
  await page.getByRole('button', { name: 'Edit Part B', exact: true }).click();
  await page.getByRole('button', { name: 'Stock', exact: true }).click();
  await page.getByLabel('This numeric quantity is an estimate', { exact: true }).check();
  await page.getByRole('button', { name: 'Confirm physical check', exact: true }).click();
  await page.getByRole('button', { name: 'Save component', exact: true }).click();
  await expect(row(page, 'Part B')).toContainText('Estimated count');
  await reopen(page);
  await expect(row(page, 'Part A')).toContainText('Verified count');
  await page.clock.setFixedTime(new Date('2027-01-03T12:00:00'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(row(page, 'Part A')).toContainText('Count check overdue');
  await page.getByRole('button', { name: 'Use one Part A', exact: true }).click();
  await expect(row(page, 'Part A')).toContainText('Changed since count');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Open menu', exact: true }).click();
  await page.getByRole('button', { name: 'Check physical stock', exact: true }).click();
  await expect(page.getByLabel('Count Part A', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/count-checklist-mobile.png', fullPage: true });
});

test('duplicate cleanup previews a kept count and preserves attachments from the removed record', async ({
  page,
}) => {
  await create(page);
  await preview(
    page,
    'LCSC Part Number,MPN,Name,Quantity,Package\nC111,TEST1,Part A,5,SOIC-8\nC111,TEST1,Part Copy,5,DIP-8',
  );
  await page
    .getByRole('combobox', { name: 'When a part already exists', exact: true })
    .selectOption('separate');
  await page.getByRole('button', { name: 'Import selected parts', exact: true }).click();
  await page.getByRole('button', { name: 'Edit Part Copy', exact: true }).click();
  await page.getByRole('button', { name: /^Files & CAD/ }).click();
  await page.locator('input[type=file]').setInputFiles({
    name: 'duplicate-datasheet.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\nDuplicate attachment fixture'),
  });
  await page.getByRole('button', { name: 'Save component', exact: true }).click();
  await page.getByRole('button', { name: 'Duplicate cleanup', exact: true }).click();
  await page.getByRole('button', { name: 'Review duplicates for Part A', exact: true }).click();
  await expect(
    page.getByRole('combobox', { name: 'Stock after merging', exact: true }),
  ).toHaveValue('keep');
  await expect(page.getByRole('dialog')).toContainText('Different package values');
  await expect(
    page.getByRole('button', { name: 'Merge reviewed duplicates', exact: true }),
  ).toBeDisabled();
  await page
    .getByLabel('I reviewed the identifiers, differences, and resulting stock.', { exact: true })
    .check();
  await page.screenshot({ path: 'test-results/duplicate-review.png', fullPage: true });
  await page.getByRole('button', { name: 'Merge reviewed duplicates', exact: true }).click();
  await expect(
    page.getByText('No matching manufacturer or supplier part numbers found.', { exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Edit Part Copy', exact: true })).toHaveCount(0);
  await expect(row(page, 'Part A')).toContainText('5 pcs');
  await reopen(page);
  await page.getByRole('button', { name: 'Edit Part A', exact: true }).click();
  await page.getByRole('button', { name: /^Files & CAD/ }).click();
  await expect(page.getByText('duplicate-datasheet.pdf', { exact: true })).toBeVisible();
});
