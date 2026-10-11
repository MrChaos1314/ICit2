import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { footprint, symbols, schematic, png, pdf, obj, stl } from '../fixtures/media';

async function setup(page, extra = [], holdUploads = false) {
  await page.goto('/');
  await page.getByLabel('Vault username', { exact: true }).fill('media-user');
  await page.getByLabel('Choose a password', { exact: true }).fill('media-password-123');
  await page.getByLabel('Confirm password', { exact: true }).fill('media-password-123');
  await page.getByRole('button', { name: 'Create encrypted inventory' }).click();
  await page.getByRole('button', { name: 'Add component', exact: true }).click();
  await page.getByLabel('Component name *', { exact: true }).fill('Preview part');
  await page.getByRole('button', { name: /^Files & CAD/ }).click();
  const files = [
    ['part.png', png],
    ['pads.kicad_mod', footprint],
    ['Device.kicad_sym', symbols],
    ['main.kicad_sch', schematic],
    ['circuit.pdf', pdf()],
    ['body.stl', stl],
    ['body.obj', obj],
    ['legacy.SchDoc', 'example unsupported format'],
    ...extra,
  ];
  if (holdUploads)
    await page.evaluate(() => {
      const original = File.prototype.arrayBuffer;
      const gate = new Promise((resolve) => {
        window.__resumeUploads = () => {
          File.prototype.arrayBuffer = original;
          resolve();
        };
      });
      File.prototype.arrayBuffer = async function () {
        await gate;
        return original.call(this);
      };
    });
  await page.locator('input[type=file]').setInputFiles(
    files.map(([name, data]) => ({
      name,
      mimeType: 'application/octet-stream',
      buffer: Buffer.isBuffer(data) ? data : Buffer.from(data),
    })),
  );
  if (holdUploads) {
    await expect(page.locator('button[type=submit]')).toBeDisabled();
    await page.locator('form').evaluate((form) => form.requestSubmit());
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.evaluate(() => window.__resumeUploads());
  }
  await page.getByRole('button', { name: 'Save component', exact: true }).click();
  await page.getByRole('button', { name: 'View media for Preview part', exact: true }).click();
}
async function select(page, name) {
  await page.getByLabel('Preview file', { exact: true }).selectOption({
    label: await page
      .getByLabel('Preview file', { exact: true })
      .locator('option')
      .filter({ hasText: name })
      .textContent(),
  });
}
async function modelReady(page, name) {
  await expect(page.getByRole('img', { name: `3D preview of ${name}`, exact: true })).toBeVisible({
    timeout: 30000,
  });
  await expect(page.getByRole('button', { name: 'Reset 3D view', exact: true })).toBeEnabled();
}

test('gallery arrows switch photos, KiCad geometry, multipage PDF and 3D models, including offline and phone layouts', async ({
  page,
  context,
}) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('icit2-theme', 'dark'));
  await setup(page);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('.picture-stage')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(page.getByRole('img', { name: 'Preview of part.png', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Next media', exact: true }).click();
  await expect(
    page.getByRole('img', { name: 'KiCad preview of pads.kicad_mod', exact: true }),
  ).toBeVisible();
  await expect(page.locator('.drawing-stage text')).toHaveText(['1', '2']);
  await page.getByRole('button', { name: 'Next media', exact: true }).press('ArrowRight');
  await expect(page.getByLabel('Preview symbol', { exact: true })).toHaveValue('R');
  await page.getByLabel('Preview symbol', { exact: true }).selectOption('TwoUnits');
  await expect(page.getByLabel('Preview symbol unit', { exact: true })).toBeVisible();
  await page.getByLabel('Preview symbol unit', { exact: true }).selectOption('2');
  await select(page, 'main.kicad_sch');
  await expect(page.locator('.drawing-stage')).toContainText('OUTPUT');
  await page.getByRole('button', { name: 'Zoom in drawing' }).click();
  await expect(page.getByText('150%', { exact: true })).toBeVisible();
  await select(page, 'circuit.pdf');
  await expect(page.getByText('Page 1 / 2', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Next PDF page', exact: true }).click();
  await expect(
    page.getByRole('img', { name: 'PDF preview of circuit.pdf, page 2', exact: true }),
  ).toBeVisible();
  await select(page, 'body.stl');
  await modelReady(page, 'body.stl');
  const canvas = page.getByRole('img', { name: '3D preview of body.stl', exact: true });
  const before = await canvas.screenshot();
  const bounds = await canvas.boundingBox();
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width / 2 + 70, bounds.y + bounds.height / 2 + 25, {
    steps: 8,
  });
  await page.mouse.up();
  expect(Buffer.compare(before, await canvas.screenshot())).not.toBe(0);
  await page.getByRole('button', { name: 'Reset 3D view', exact: true }).click();
  await select(page, 'body.obj');
  await modelReady(page, 'body.obj');
  await select(page, 'legacy.SchDoc');
  await expect(page.getByText('No preview for this format yet', { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/media-mobile.png', fullPage: true });
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await page.getByLabel('Vault username', { exact: true }).fill('media-user');
  await page.getByLabel('Vault password', { exact: true }).fill('media-password-123');
  await page.getByRole('button', { name: 'Unlock inventory' }).click();
  await page.getByRole('button', { name: 'View media for Preview part', exact: true }).click();
  await select(page, 'pads.kicad_mod');
  await expect(page.locator('.drawing-stage')).toBeVisible();
  await select(page, 'circuit.pdf');
  await expect(page.getByText('Page 1 / 2', { exact: true })).toBeVisible();
  await select(page, 'body.stl');
  await modelReady(page, 'body.stl');
  expect(errors).toEqual([]);
});

test('STEP conversion and SVG viewing stay local; corrupt CAD fails without trapping navigation', async ({
  page,
  context,
}) => {
  const outside = [];
  page.on('request', (r) => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith('http://127.0.0.1:4173'))
      outside.push(r.url());
  });
  const step = await readFile(
    'node_modules/occt-import-js/test/testfiles/simple-basic-cube/cube.stp',
  );
  await setup(page, [
    ['body.step', step],
    ['broken.stl', 'this is not an STL'],
    [
      'export.svg',
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><script>window.__badSVG=true</script><image href="https://example.com/tracker.png"/><rect width="100" height="100" fill="green"/></svg>',
    ],
  ]);
  await select(page, 'export.svg');
  await expect
    .poll(() =>
      page.getByRole('img', { name: 'Preview of export.svg' }).evaluate((i) => i.naturalWidth),
    )
    .toBe(100);
  expect(await page.evaluate(() => window.__badSVG)).toBeUndefined();
  await select(page, 'body.step');
  await modelReady(page, 'body.step');
  await page.screenshot({ path: 'test-results/media-step.png', fullPage: true });
  await select(page, 'broken.stl');
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByRole('button', { name: 'Previous media', exact: true }).click();
  await modelReady(page, 'body.step');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await select(page, 'pads.kicad_mod');
  await expect(page.locator('.drawing-stage')).toBeVisible();
  await select(page, 'body.step');
  await modelReady(page, 'body.step');
  expect(outside).toEqual([]);
});

test('resource badges identify available types and open matching previews or web links on desktop and mobile', async ({
  page,
  context,
}) => {
  await setup(page, [], true);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.getByRole('columnheader', { name: 'LOCATION', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Edit Preview part', exact: true }).click();
  await expect(page.getByLabel('Storage location', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: /^Files & CAD/ }).click();
  await page.getByLabel('Attachment type', { exact: true }).selectOption('Other');
  await page.locator('input[type=file]').setInputFiles({
    name: 'notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Example notes'),
  });
  for (const [i, kind] of ['Product', 'CAD resources', 'Reference'].entries()) {
    await page.getByRole('button', { name: 'Add link', exact: true }).click();
    await page.getByLabel(`Link ${i + 1} type`, { exact: true }).selectOption(kind);
    await page
      .getByLabel(`Link ${i + 1} URL`, { exact: true })
      .fill(`https://example.com/resource-${i}`);
  }
  await page.getByRole('button', { name: 'Add link', exact: true }).click(); // An empty link is not available.
  await page.getByLabel('Link 4 type', { exact: true }).selectOption('Datasheet');
  await page.getByRole('button', { name: 'Save component', exact: true }).click();
  const resources = page.getByRole('group', { name: 'Resources for Preview part', exact: true });
  await expect(resources.getByRole('button')).toHaveCount(10);
  for (const label of [
    'Images',
    'Datasheets',
    'Footprints',
    'Symbols',
    'Schematics',
    '3D models',
    'CAD resources',
    'Product pages',
    'Reference links',
    'Other files',
  ]) {
    await expect(
      resources.getByRole('button', { name: new RegExp(`^${label} for`) }),
    ).toBeVisible();
  }
  await expect(resources.getByRole('button', { name: /^3D models for/ })).toHaveAttribute(
    'title',
    '3D models · 2 embedded files',
  );
  await expect(resources.getByRole('button', { name: /^Datasheets for/ })).toHaveAttribute(
    'title',
    'Datasheets · 1 embedded file',
  );
  await page.screenshot({ path: 'test-results/resources-desktop.png', fullPage: true });
  await resources.getByRole('button', { name: /^Footprints for/ }).click();
  await expect(
    page.getByRole('img', { name: 'KiCad preview of pads.kicad_mod', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await resources.getByRole('button', { name: /^Product pages for/ }).click();
  await expect(page.getByLabel('Link 1 URL', { exact: true })).toHaveValue(
    'https://example.com/resource-0',
  );
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(resources.getByRole('button', { name: /^Footprints for/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/resources-mobile.png', fullPage: true });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await page.getByLabel('Vault username', { exact: true }).fill('media-user');
  await page.getByLabel('Vault password', { exact: true }).fill('media-password-123');
  await page.getByRole('button', { name: 'Unlock inventory' }).click();
  await expect(resources.getByRole('button')).toHaveCount(10);
  await resources.getByRole('button', { name: /^Images for/ }).click();
  await expect(page.getByRole('img', { name: 'Preview of part.png', exact: true })).toBeVisible();
});
