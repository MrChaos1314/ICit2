import { test, expect } from '@playwright/test';

test('values are visible for imported and edited parts on desktop, phone, and offline', async ({
  page,
  context,
}) => {
  const requests = [],
    errors = [];
  page.on('request', (r) => {
    if (r.url().startsWith('https:')) requests.push(r.url());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await page.getByLabel('Vault username', { exact: true }).fill('values-user');
  await page.getByLabel('Choose a password', { exact: true }).fill('values-password-123');
  await page.getByLabel('Confirm password', { exact: true }).fill('values-password-123');
  await page.getByRole('button', { name: 'Create encrypted inventory' }).click();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page.locator('input[type=file]').setInputFiles({
    name: 'values.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      [
        'Name,MPN,Category,Quantity,Description,Resistance (Ohms),Capacitance,Value',
        'Sense resistor,R-TEST,Resistors,10,1kΩ resistor,4700,,',
        'Filter capacitor,C-TEST,Capacitors,10,100nF capacitor,,22 nF,',
        'Power inductor,L-TEST,Other,10,700mA 82uH 975mΩ Shielded Inductor,,,',
        'Supply capacitor,C-GENERIC,Capacitors,10,Capacitor,,,2.2 µF',
        'Controller,MCU-TEST,Microcontrollers,10,Microcontroller,,,',
      ].join('\n'),
    ),
  });
  await page.getByRole('button', { name: 'Preview import' }).click();
  await page.getByRole('button', { name: 'Import selected parts' }).click();
  const row = (name) =>
    page.getByRole('row').filter({ has: page.getByLabel(`Select ${name}`, { exact: true }) });
  await expect(page.getByRole('columnheader', { name: 'VALUE', exact: true })).toBeVisible();
  for (const [name, value] of [
    ['Sense resistor', '4700 Ω'],
    ['Filter capacitor', '22 nF'],
    ['Power inductor', '82 µH'],
    ['Supply capacitor', '2.2 µF'],
  ]) {
    await expect(row(name).locator('.value-cell strong')).toHaveText(value);
    await expect(row(name).locator('.stock-badge')).toHaveText('10 pcs');
  }
  await expect(row('Controller').getByLabel('Value not set')).toBeVisible();
  await page.screenshot({ path: 'test-results/component-values-desktop.png', fullPage: true });
  await page.getByRole('button', { name: 'Edit Sense resistor', exact: true }).click();
  await page.getByRole('button', { name: 'Attributes', exact: true }).click();
  await page.getByLabel('Attribute 1 value', { exact: true }).fill('6800');
  await page.getByRole('button', { name: 'Save component', exact: true }).click();
  await expect(row('Sense resistor').locator('.value-cell strong')).toHaveText('6800 Ω');
  await page.getByRole('button', { name: 'Switch to dark mode', exact: true }).click();
  await expect(row('Sense resistor').locator('.value-cell strong')).toHaveCSS(
    'color',
    'rgb(228, 234, 223)',
  );
  await expect(page.getByRole('button', { name: 'Add component', exact: true })).toBeEnabled();
  await page.screenshot({ path: 'test-results/component-values-dark.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  for (const name of ['Sense resistor', 'Filter capacitor', 'Power inductor', 'Supply capacitor']) {
    await expect(row(name).locator('.value-cell strong')).toBeVisible();
    await expect(row(name).locator('.stock-badge')).toBeVisible();
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/component-values-mobile.png', fullPage: true });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.getByRole('button', { name: 'Lock inventory', exact: true }).click();
  await context.setOffline(true);
  await page.reload();
  await page.getByLabel('Vault username', { exact: true }).fill('values-user');
  await page.getByLabel('Vault password', { exact: true }).fill('values-password-123');
  await page.getByRole('button', { name: 'Unlock inventory' }).click();
  await expect(row('Sense resistor').locator('.value-cell strong')).toHaveText('6800 Ω');
  await expect(row('Power inductor').locator('.value-cell strong')).toHaveText('82 µH');
  expect(requests).toEqual([]);
  expect(errors).toEqual([]);
});
