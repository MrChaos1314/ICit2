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

test('a mistaken import-history record can be removed without changing stock, then the same preview can be imported again', async ({
  page,
}) => {
  await create(page);
  await preview(page);
  await page.getByRole('button', { name: 'Import selected parts', exact: true }).click();
  await expect(row(page, 'Part A')).toContainText('5 pcs');
  await preview(page, order, 'same-purchase.csv');
  await expect(page.getByLabel('Select row 2', { exact: true })).toBeDisabled();
  await page.getByLabel('Row 2 name', { exact: true }).fill('Reviewed Part A');
  await page.getByRole('button', { name: 'Review matching history', exact: true }).click();
  await expect(page.getByText('Matches the current spreadsheet', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Remove from history', exact: true }).click();
  await page.getByRole('button', { name: 'Keep record', exact: true }).click();
  await page.getByRole('button', { name: 'Back to spreadsheet', exact: true }).click();
  await expect(page.getByLabel('Select row 2', { exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Review matching history', exact: true }).click();
  await page.getByRole('button', { name: 'Remove from history', exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'test-results/import-history-removal-mobile.png', fullPage: true });
  await expect(page.getByRole('group', { name: 'Confirm history removal' })).toContainText(
    'Components and owned quantities stay as they are.',
  );
  await page.getByRole('button', { name: 'Confirm removal', exact: true }).click();
  await expect(page.getByText('No imports recorded yet.', { exact: true })).toBeVisible();
  await expect(page.getByRole('dialog')).toContainText('Components and stock are unchanged.');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(row(page, 'Part A')).toContainText('5 pcs');
  await expect(row(page, 'Part B')).toContainText('8 pcs');
  await page.getByRole('button', { name: 'Back to spreadsheet', exact: true }).click();
  await expect(page.getByLabel('Row 2 name', { exact: true })).toHaveValue('Reviewed Part A');
  await expect(page.getByLabel('Select row 2', { exact: true })).toBeChecked();
  await expect(page.getByLabel('Select row 3', { exact: true })).toBeChecked();
  await expect(page.getByText('Previously imported order or file.', { exact: true })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole('combobox', { name: 'When a part already exists', exact: true }),
  ).toHaveValue('skip');
  await expect(page.getByText(/“Skip duplicates” would skip every selected row/)).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Import selected parts', exact: true }),
  ).toBeDisabled();
  await page.getByRole('button', { name: 'Add quantities to existing stock', exact: true }).click();
  await expect(row(page, 'Part A')).toContainText('10 pcs');
  await expect(row(page, 'Part B')).toContainText('16 pcs');
  await page.context().setOffline(true);
  await reopen(page);
  await preview(page);
  await expect(page.getByLabel('Select row 2', { exact: true })).toBeDisabled();
  await expect(
    page.getByRole('button', { name: 'Add quantities to existing stock', exact: true }),
  ).toBeDisabled();
  await page.getByRole('button', { name: 'Import history', exact: true }).click();
  await expect(page.locator('.import-receipt')).toHaveCount(1);
  await expect(page.locator('.import-receipt')).toContainText('same-purchase.csv');
});

test('direct stock addition works after reopening a removed history record and respects selections and partial history', async ({
  page,
}) => {
  await create(page);
  await preview(page);
  await page.getByRole('button', { name: 'Import selected parts', exact: true }).click();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page.getByRole('button', { name: 'Import history', exact: true }).click();
  await page.getByRole('button', { name: 'Remove from history', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm removal', exact: true }).click();
  await expect(page.getByText('No imports recorded yet.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await reopen(page);
  await preview(page);
  await page.getByLabel('Select row 3', { exact: true }).uncheck();
  await page.setViewportSize({ width: 390, height: 844 });
  const addStock = page.getByRole('button', {
    name: 'Add quantities to existing stock',
    exact: true,
  });
  await addStock.scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/reimport-stock-mobile.png', fullPage: true });
  await addStock.click();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(row(page, 'Part A')).toContainText('10 pcs');
  await expect(row(page, 'Part B')).toContainText('8 pcs');
  await preview(page);
  await expect(page.getByLabel('Select row 2', { exact: true })).toBeDisabled();
  await expect(page.getByLabel('Select row 3', { exact: true })).toBeChecked();
  await page.getByLabel('Select row 3', { exact: true }).uncheck();
  await expect(addStock).toBeDisabled();
  await page.getByLabel('Select row 3', { exact: true }).check();
  await addStock.click();
  await expect(row(page, 'Part A')).toContainText('10 pcs');
  await expect(row(page, 'Part B')).toContainText('16 pcs');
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

test('multi-selection reviews exact and approximate stock, cancels safely, and persists only selected changes offline', async ({
  page,
  context,
}) => {
  await create(page);
  await preview(page, `${order}\nC333,TEST3,Spare,13,`);
  await page.getByRole('button', { name: 'Import selected parts', exact: true }).click();
  await page.getByRole('button', { name: 'Edit Part B', exact: true }).click();
  await page.getByRole('button', { name: 'Stock', exact: true }).click();
  await page.getByRole('button', { name: 'Approximate level', exact: true }).click();
  await page.getByRole('button', { name: 'Plenty', exact: true }).click();
  await page.getByRole('button', { name: /^Files & CAD/ }).click();
  await page.locator('input[type=file]').setInputFiles({
    name: 'kept.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\nBulk stock resource fixture'),
  });
  await page.getByRole('button', { name: 'Save component', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Select Part A', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Select Part B', exact: true }).check();
  expect(
    await page
      .getByRole('checkbox', { name: 'Select all 3 matching components', exact: true })
      .evaluate((el) => el.indeterminate),
  ).toBe(true);
  const actions = page.getByRole('region', { name: 'Selected component actions', exact: true });
  await expect(actions).toContainText('2 selected');
  await page.getByRole('button', { name: 'Mark out of stock', exact: true }).click();
  const review = page.getByRole('list', { name: 'Stock changes to apply', exact: true });
  await expect(review).toContainText('5 pcs → 0 pcs');
  await expect(review).toContainText('Plenty → Empty');
  await expect(review).not.toContainText('Spare');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(row(page, 'Part A')).toContainText('5 pcs');
  await expect(row(page, 'Part B')).toContainText('Plenty');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('checkbox', { name: 'Select Part A', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/bulk-selection-mobile.png', fullPage: true });
  await page.getByRole('button', { name: 'Mark out of stock', exact: true }).click();
  await page.screenshot({ path: 'test-results/bulk-review-mobile.png', fullPage: true });
  await page.getByRole('button', { name: 'Mark 2 out of stock', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // The mobile edit button is hidden; select the row through its retained checkbox.
  const mobileRow = (name) =>
    page
      .getByRole('row')
      .filter({ has: page.getByRole('checkbox', { name: `Select ${name}`, exact: true }) });
  await expect(mobileRow('Part A')).toContainText('0 pcs');
  await expect(mobileRow('Part B')).toContainText('Empty');
  await expect(mobileRow('Spare')).toContainText('13 pcs');
  await expect(actions).toHaveCount(0);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await page.getByLabel('Vault username', { exact: true }).fill('care-user');
  await page.getByLabel('Vault password', { exact: true }).fill('inventory-care-passphrase');
  await page.getByRole('button', { name: 'Unlock inventory', exact: true }).click();
  await expect(mobileRow('Part A')).toContainText('0 pcs');
  await expect(mobileRow('Part B')).toContainText('Empty');
  await expect(mobileRow('Spare')).toContainText('13 pcs');
  await expect(
    page.getByRole('checkbox', { name: 'Select Part A', exact: true }),
  ).not.toBeChecked();
  await expect(
    page
      .getByRole('group', { name: 'Resources for Part B', exact: true })
      .getByRole('button', { name: /^Datasheets for/ }),
  ).toBeVisible();
});

test('select all covers unloaded matches, supports deselection, and clears when filters change', async ({
  page,
}) => {
  await create(page);
  await preview(
    page,
    'LCSC Part Number,MPN,Name,Quantity\n' +
      Array.from(
        { length: 105 },
        (_, i) => `C${1000 + i},TEST${i},Batch ${String(i).padStart(3, '0')},5`,
      ).join('\n'),
  );
  await page.getByRole('button', { name: 'Import selected parts', exact: true }).click();
  const all = page.getByRole('checkbox', {
    name: 'Select all 105 matching components',
    exact: true,
  });
  await all.check();
  const actions = page.getByRole('region', { name: 'Selected component actions', exact: true });
  await expect(actions).toContainText('105 selected');
  await expect(page.locator('.component-select input')).toHaveCount(100);
  await page.getByRole('button', { name: 'Show 100 more', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Select Batch 104', exact: true })).toBeChecked();
  await page.getByRole('checkbox', { name: 'Select Batch 104', exact: true }).uncheck();
  await expect(actions).toContainText('104 selected');
  await page.getByRole('button', { name: 'Clear selection', exact: true }).click();
  await expect(actions).toHaveCount(0);
  await all.check();
  await page.getByLabel('Filter stock mode', { exact: true }).selectOption('exact');
  await expect(all).not.toBeChecked();
  await expect(actions).toHaveCount(0);
  await all.check();
  await page.getByLabel('Search components', { exact: true }).fill('Batch 000');
  await expect(actions).toHaveCount(0);
  await page.getByRole('button', { name: 'Clear search', exact: true }).click();
  await all.check();
  await page.getByLabel('Sort components', { exact: true }).selectOption('name');
  await expect(actions).toContainText('105 selected');
  await page.getByRole('button', { name: 'Mark out of stock', exact: true }).click();
  await expect(
    page.getByRole('list', { name: 'Stock changes to apply', exact: true }).getByRole('listitem'),
  ).toHaveCount(105);
  await page.getByRole('button', { name: 'Mark 105 out of stock', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Show 100 more', exact: true }).click();
  await expect(row(page, 'Batch 104')).toContainText('0 pcs');
  await expect(page.locator('.inventory-table .stock-badge')).toHaveText(Array(105).fill('0 pcs'));
});

test('flags repeats within the sheet and leaves skipped lines available', async ({ page }) => {
  await create(page);
  const text = 'Name,LCSC Part Number,Quantity\nResistor,C10001,5\nResistor,C10001,7';
  await preview(page, text);
  await expect(page.getByText('Repeated in this order', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Import selected parts' }).click();
  await expect(row(page, 'Resistor')).toContainText('5 pcs');
  await preview(page, text);
  await expect(page.getByLabel('Select row 2', { exact: true })).toBeDisabled();
  await expect(page.getByLabel('Select row 3', { exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Add quantities to existing stock' }).click();
  await expect(row(page, 'Resistor')).toContainText('12 pcs');
});

test('reviews, edits and deselects individual items beyond the first 500 while offline', async ({
  page,
  context,
}) => {
  await create(page);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await context.setOffline(true);
  const entries = Array.from({ length: 501 }, (_, n) => 'Demo' + n + ',C' + (10000 + n) + ',2');
  await preview(page, ['Name,LCSC Part Number,Quantity', ...entries].join('\n'));
  await page.getByText(/501 selected/).waitFor();
  await page.getByLabel('Preview page').selectOption({ label: '6' });
  await expect(page.getByLabel('Row 502 name')).toHaveValue('Demo500');
  const last = page.getByLabel('Select row 502', { exact: true });
  await last.uncheck();
  await expect(page.getByText(/500 selected/)).toBeVisible();
  await page.getByRole('button', { name: 'Previous page' }).click();
  await page.getByLabel('Row 501 name').fill('Edited last included part');
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(last).not.toBeChecked();
  await page.getByRole('button', { name: 'Import selected parts' }).click();
  await expect(page.getByText(/500 component records imported/)).toBeVisible();
  await page.getByLabel('Search components').fill('C10499');
  await expect(row(page, 'Edited last included part')).toBeVisible();
  await page.getByLabel('Search components').fill('C10500');
  await expect(row(page, 'Edited last included part')).toHaveCount(0);
  await expect(row(page, 'Demo500')).toHaveCount(0);
});

test('imports 20,000 parts, reopens the inventory and blocks a second receipt on page 200', async ({
  page,
}) => {
  test.setTimeout(120000);
  await page.goto('/');
  await page.getByLabel('Protect this inventory with a password').uncheck();
  const button = (name) => page.getByRole('button', { name, exact: true });
  await button('Create unencrypted inventory').click();
  const lines = Array.from(
    { length: 20000 },
    (_, i) => 'Resistor ' + i + ',R' + i + ',C' + (10000 + i) + ',2',
  );
  const csv = ['Name,Manufacturer Part Number,LCSC Part Number,Quantity', ...lines].join('\n');
  const lastPage = async () => {
    await preview(page, csv);
    await page.getByLabel('Preview page').selectOption({ label: '200' });
    await expect(page.getByLabel('Row 20001 name', { exact: true })).toHaveValue('Resistor 19999');
  };
  await lastPage();
  await button('Import selected parts').click();
  await page.getByText(/20000 component records imported/).waitFor();
  await button('Close inventory').click();
  await button('Open without password').click();
  await page.getByLabel('Search components').fill('C29999');
  await expect(row(page, 'Resistor 19999')).toContainText('2 pcs');
  await lastPage();
  await expect(page.getByLabel('Select row 20001', { exact: true })).toBeDisabled();
  await expect(button('Import selected parts')).toBeDisabled();
});
