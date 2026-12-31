import { _electron as electron } from 'playwright';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { footprint, schematic, pdf, png } from '../tests/fixtures/media.js';
const dir = await mkdtemp(path.join(tmpdir(), 'icit2-desktop-test-'));
const file = path.join(dir, 'test.icit'),
  copy = path.join(dir, 'copy.icit');
let app;
try {
  app = await electron.launch({
    chromiumSandbox: process.getuid?.() !== 0,
    executablePath: process.env.ICIT2_DESKTOP_BINARY || undefined,
    args: [
      ...(process.env.ICIT2_DESKTOP_BINARY ? [] : ['.']),
      `--user-data-dir=${path.join(dir, 'profile')}`,
      ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []),
      ...(process.env.ICIT2_SOFTWARE_GL === '1'
        ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
        : []),
    ],
    timeout: 30000,
  });
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.waitForLoadState('domcontentloaded');
  assert.equal(await page.evaluate(() => typeof process), 'undefined');
  assert.equal(await page.evaluate(() => !!window.icitDesktop && !!crypto.subtle), true);
  await page.getByRole('button', { name: 'Switch to dark mode', exact: true }).click();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  await app.evaluate(({ ipcMain }) => {
    global.__icitSupplierRequests = 0;
    global.__icitImageRequests = 0;
    ipcMain.removeHandler('asset:fetch');
    ipcMain.handle('asset:fetch', () => {
      global.__icitImageRequests++;
      return {
        name: 'component.png',
        mime: 'image/png',
        data: Array.from(
          Buffer.from(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
            'base64',
          ),
        ),
      };
    });
    ipcMain.removeHandler('supplier:fetch');
    ipcMain.handle('supplier:fetch', () => {
      global.__icitSupplierRequests++;
      if (global.__icitSupplierUnavailable)
        return '<script type="application/ld+json">{"@type":"Product","name":"RP2040","mpn":"RP2040","sku":"C2040","image":"https://cdn.example.com/component.png","category":"Microcontrollers","offers":{"availability":"https://schema.org/OutOfStock","inventoryLevel":0}}</script>';
      return '<script type="application/ld+json">{"@type":"Product","name":"RP2040","mpn":"RP2040","sku":"C2040","image":"https://cdn.example.com/component.png","category":"Microcontrollers","offers":{"availability":"https://schema.org/InStock","inventoryLevel":99}}</script>';
    });
  });
  await page.getByLabel('Vault username', { exact: true }).fill('desktop-test');
  await page.getByLabel('Choose a password', { exact: true }).fill('desktop-test-passphrase');
  await page.getByLabel('Confirm password', { exact: true }).fill('desktop-test-passphrase');
  await page.getByLabel('Include four clearly labeled example components').check();
  await page.getByRole('button', { name: 'Create encrypted inventory' }).click();
  await page.getByRole('heading', { name: 'Everything on your bench.' }).waitFor();
  for (const [name, value] of [
    ['10 kΩ resistor', '10 kΩ'],
    ['100 nF capacitor', '100 nF'],
  ]) {
    const row = page
      .getByRole('row')
      .filter({ has: page.getByLabel(`Select ${name}`, { exact: true }) });
    assert.equal(await row.locator('.value-cell strong').textContent(), value);
  }
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
  }, file);
  await page.getByLabel('Save encrypted inventory').click();
  await page.getByText('Encrypted inventory saved.', { exact: true }).waitFor();
  const original = await readFile(file);
  assert.equal(original.subarray(0, 8).toString(), 'ICIT2DB1');
  assert.equal(original.includes(Buffer.from('RP2040')), false);
  await page.getByRole('button', { name: 'Add one RP2040' }).click();
  await page
    .getByRole('row')
    .filter({ has: page.getByRole('button', { name: 'Edit RP2040' }) })
    .getByText('13 pcs', { exact: true })
    .waitFor();
  await page.getByRole('button', { name: 'Add one RP2040' }).waitFor({ state: 'visible' });
  // Wait on the application's actual save state, not a fixed delay.
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll('button')].find(
        (b) => b.getAttribute('aria-label') === 'Add one RP2040',
      )?.disabled === false,
  );
  assert.notDeepEqual(await readFile(file), original);
  assert.deepEqual(await readFile(`${file}.bak`), original);
  await writeFile(file, original); // another device changed the on-disk inventory
  await page.getByRole('button', { name: 'Add one RP2040' }).click();
  await page.getByRole('alert').filter({ hasText: 'changed on disk' }).waitFor();
  assert.deepEqual(await readFile(file), original);
  // A save dialog returning the active path must not reset its conflict check.
  await page.getByRole('button', { name: 'Sync & export', exact: true }).click();
  await page.getByRole('button', { name: 'Export encrypted .icit file' }).click();
  await page
    .getByRole('dialog')
    .getByRole('alert')
    .filter({ hasText: 'changed on disk' })
    .waitFor();
  assert.deepEqual(await readFile(file), original);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
  }, copy);
  await page.getByRole('button', { name: 'Sync & export', exact: true }).click();
  await page.getByRole('button', { name: 'Export encrypted .icit file' }).click();
  await page.getByText('Encrypted inventory exported.', { exact: false }).waitFor();
  assert.equal((await readFile(copy)).subarray(0, 8).toString(), 'ICIT2DB1');
  await page
    .getByRole('dialog')
    .getByText(/Autosave stays on/)
    .waitFor();
  await page.getByRole('button', { name: 'Save as…' }).click();
  await page
    .getByRole('dialog')
    .getByText(/Autosave now uses/)
    .waitFor();
  assert.deepEqual(await readFile(file), original);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  const beforeBuild = await readFile(copy);
  await page.getByRole('button', { name: 'Project BOMs', exact: true }).click();
  await page.locator('input[type=file]').setInputFiles({
    name: 'desktop-bom.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Reference,MPN,Quantity\n"U1,U2",RP2040,2'),
  });
  await page.getByRole('button', { name: 'Match inventory' }).click();
  await page.getByRole('button', { name: 'Preview deduction' }).click();
  await page.getByRole('button', { name: 'Apply stock deduction' }).click();
  await page.getByText(/2 pieces recorded as used/).waitFor();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  assert.notDeepEqual(await readFile(copy), beforeBuild);
  assert.equal((await readFile(copy)).includes(Buffer.from('desktop-bom')), false);
  await page.getByRole('button', { name: 'Lock inventory', exact: true }).click();
  await page.getByRole('heading', { name: 'Open your component library.' }).waitFor();
  await page.getByLabel('Vault username', { exact: true }).fill('desktop-test');
  await page.getByLabel('Vault password', { exact: true }).fill('desktop-test-passphrase');
  await page.getByRole('button', { name: 'Unlock inventory' }).click();
  await page
    .getByRole('row')
    .filter({ has: page.getByRole('button', { name: 'Edit RP2040' }) })
    .getByText('12 pcs', { exact: true })
    .waitFor();
  await page.getByRole('button', { name: 'Project BOMs', exact: true }).click();
  await page.getByRole('button', { name: 'Build history', exact: true }).click();
  await page.getByRole('button', { name: 'View receipt', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Close dialog' }).click();
  await page.getByRole('button', { name: 'Edit RP2040', exact: true }).click();
  await page.getByRole('combobox', { name: 'Supplier', exact: true }).selectOption('LCSC');
  await page.getByLabel('Supplier part number', { exact: true }).fill('C2040');
  await page.getByRole('button', { name: 'Save component', exact: true }).click();
  assert.equal(await app.evaluate(() => global.__icitSupplierRequests), 0);
  assert.equal(await app.evaluate(() => global.__icitImageRequests), 0);
  await page.getByRole('button', { name: 'Supplier updates', exact: true }).click();
  assert.equal(await page.getByLabel('Refresh once when I open this inventory').isChecked(), false);
  await page.getByRole('button', { name: 'Refresh all', exact: true }).click();
  await page.getByText(/Refresh finished. 1 updated/).waitFor();
  await page
    .getByLabel('Supplier data for RP2040', { exact: true })
    .getByText('Product image saved offline', { exact: true })
    .waitFor();
  await page.waitForFunction(
    () => document.querySelector('img[alt="Product image for RP2040"]')?.naturalWidth === 1,
  );
  assert.equal(await app.evaluate(() => global.__icitImageRequests), 1);
  assert.equal(
    await page
      .getByLabel('Supplier data for RP2040', { exact: true })
      .textContent()
      .then((t) => t.includes('99 available') && t.includes('You own: 12 pcs')),
    true,
  );
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.getByRole('button', { name: 'Lock inventory', exact: true }).click();
  await page.getByLabel('Vault username', { exact: true }).fill('desktop-test');
  await page.getByLabel('Vault password', { exact: true }).fill('desktop-test-passphrase');
  await page.getByRole('button', { name: 'Unlock inventory' }).click();
  await page.getByRole('button', { name: 'Supplier updates', exact: true }).click();
  await page
    .getByLabel('Supplier data for RP2040', { exact: true })
    .getByText('LCSC · In stock · 99 available', { exact: true })
    .waitFor();
  assert.equal(await app.evaluate(() => global.__icitSupplierRequests), 1);
  await page.waitForFunction(
    () => document.querySelector('img[alt="Product image for RP2040"]')?.naturalWidth === 1,
  );
  assert.equal(await app.evaluate(() => global.__icitImageRequests), 1);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.getByRole('button', { name: 'Edit RP2040', exact: true }).click();
  await page.getByRole('button', { name: 'Stock', exact: true }).click();
  await page.getByLabel('Show low-stock warning at or below', { exact: true }).fill('20');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Accept warning', exact: true })
    .click();
  await page.getByRole('button', { name: 'Save component', exact: true }).click();
  await page.getByRole('button', { name: 'Supplier updates', exact: true }).click();
  await app.evaluate(() => {
    global.__icitSupplierUnavailable = true;
  });
  await page.getByRole('button', { name: 'Refresh all', exact: true }).click();
  const card = page.getByLabel('Supplier data for RP2040', { exact: true });
  await card.getByText('LCSC · Out of stock · 0 available', { exact: true }).waitFor();
  await card.getByLabel('Expected availability date', { exact: true }).fill('2099-01-01');
  await card.getByRole('button', { name: 'Available later', exact: true }).click();
  await card
    .getByText('Expected availability: 2099-01-01 · warning paused', { exact: true })
    .waitFor();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.getByRole('button', { name: 'Lock inventory', exact: true }).click();
  await page.getByLabel('Vault username', { exact: true }).fill('desktop-test');
  await page.getByLabel('Vault password', { exact: true }).fill('desktop-test-passphrase');
  await page.getByRole('button', { name: 'Unlock inventory' }).click();
  await page
    .getByRole('row')
    .filter({ has: page.getByRole('button', { name: 'Edit RP2040', exact: true }) })
    .getByText('Warning accepted', { exact: true })
    .waitFor();
  await page.getByRole('button', { name: 'Supplier updates', exact: true }).click();
  await card
    .getByText('Expected availability: 2099-01-01 · warning paused', { exact: true })
    .waitFor();
  assert.equal(await app.evaluate(() => global.__icitSupplierRequests), 2);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.getByRole('button', { name: 'Check physical stock', exact: true }).click();
  await page.getByRole('button', { name: 'Save check for RP2040', exact: true }).click();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  const importCSV =
    'LCSC Part Number,MPN,Name,Quantity\nC888,DESKTOP-TEST,Desktop order A,3\nC888,DESKTOP-TEST,Desktop order copy,3';
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page.locator('input[type=file]').setInputFiles({
    name: 'desktop-order.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(importCSV),
  });
  await page.getByRole('button', { name: 'Preview import', exact: true }).click();
  await page
    .getByRole('combobox', { name: 'When a part already exists', exact: true })
    .selectOption('separate');
  await page.getByRole('button', { name: 'Import selected parts', exact: true }).click();
  await page.getByRole('button', { name: 'Duplicate cleanup', exact: true }).click();
  await page
    .getByRole('button', { name: 'Review duplicates for Desktop order A', exact: true })
    .click();
  await page
    .getByLabel('I reviewed the identifiers, differences, and resulting stock.', { exact: true })
    .check();
  await page.getByRole('button', { name: 'Merge reviewed duplicates', exact: true }).click();
  await page
    .getByText('No matching manufacturer or supplier part numbers found.', { exact: true })
    .waitFor();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.getByRole('button', { name: 'Lock inventory', exact: true }).click();
  await page.getByLabel('Vault username', { exact: true }).fill('desktop-test');
  await page.getByLabel('Vault password', { exact: true }).fill('desktop-test-passphrase');
  await page.getByRole('button', { name: 'Unlock inventory', exact: true }).click();
  await page
    .getByRole('row')
    .filter({ has: page.getByRole('button', { name: 'Edit RP2040', exact: true }) })
    .getByText('Verified count', { exact: true })
    .waitFor();
  await page
    .getByRole('row')
    .filter({ has: page.getByRole('button', { name: 'Edit Desktop order A', exact: true }) })
    .getByText('3 pcs', { exact: true })
    .waitFor();
  assert.equal(
    await page.getByRole('button', { name: 'Edit Desktop order copy', exact: true }).count(),
    0,
  );
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page.locator('input[type=file]').setInputFiles({
    name: 'renamed-desktop-order.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(importCSV),
  });
  await page.getByRole('button', { name: 'Preview import', exact: true }).click();
  await page.getByText('Previously imported order or file.', { exact: true }).waitFor();
  assert.equal(
    await page.getByRole('button', { name: 'Import selected parts', exact: true }).isDisabled(),
    true,
  );
  assert.equal(await app.evaluate(() => global.__icitSupplierRequests), 2);
  assert.deepEqual(errors, []);
  await page.getByRole('button', { name: 'Review matching history', exact: true }).click();
  await page.getByRole('button', { name: 'Remove from history', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm removal', exact: true }).click();
  await page.getByText('No imports recorded yet.', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Back to spreadsheet', exact: true }).click();
  assert.equal(await page.getByLabel('Select row 2', { exact: true }).isEnabled(), true);
  assert.equal(await page.getByLabel('Select row 2', { exact: true }).isChecked(), true);
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await page.getByRole('button', { name: 'Lock inventory', exact: true }).click();
  await page.getByLabel('Vault username', { exact: true }).fill('desktop-test');
  await page.getByLabel('Vault password', { exact: true }).fill('desktop-test-passphrase');
  await page.getByRole('button', { name: 'Unlock inventory', exact: true }).click();
  await page
    .getByRole('row')
    .filter({ has: page.getByRole('button', { name: 'Edit Desktop order A', exact: true }) })
    .getByText('3 pcs', { exact: true })
    .waitFor();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page.getByRole('button', { name: 'Import history', exact: true }).click();
  await page.getByText('No imports recorded yet.', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Spreadsheet', exact: true }).click();
  await page.locator('input[type=file]').setInputFiles({
    name: 'desktop-order-again.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(importCSV),
  });
  await page.getByRole('button', { name: 'Preview import', exact: true }).click();
  assert.equal(
    await page
      .getByRole('combobox', { name: 'When a part already exists', exact: true })
      .inputValue(),
    'skip',
  );
  assert.equal(
    await page.getByRole('button', { name: 'Import selected parts', exact: true }).isDisabled(),
    true,
  );
  await page.getByRole('button', { name: 'Add quantities to existing stock', exact: true }).click();
  await page
    .getByRole('row')
    .filter({ has: page.getByRole('button', { name: 'Edit Desktop order A', exact: true }) })
    .getByText('9 pcs', { exact: true })
    .waitFor();
  await page.getByRole('button', { name: 'Edit RP2040', exact: true }).click();
  await page.getByRole('button', { name: /^Files & CAD/ }).click();
  const step = await readFile(
    'node_modules/occt-import-js/test/testfiles/simple-basic-cube/cube.stp',
  );
  await page.locator('input[type=file]').setInputFiles([
    { name: 'pads.kicad_mod', mimeType: 'text/plain', buffer: Buffer.from(footprint) },
    { name: 'main.kicad_sch', mimeType: 'text/plain', buffer: Buffer.from(schematic) },
    { name: 'circuit.pdf', mimeType: 'application/pdf', buffer: pdf() },
    { name: 'body.step', mimeType: 'application/octet-stream', buffer: step },
  ]);
  await page.getByRole('button', { name: 'Preview pads.kicad_mod', exact: true }).click();
  await page.getByRole('img', { name: 'KiCad preview of pads.kicad_mod', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Save component', exact: true }).click();
  await page.getByRole('button', { name: 'View media for RP2040', exact: true }).click();
  for (const [label, accessible] of [
    ['Schematic · main.kicad_sch', 'KiCad preview of main.kicad_sch'],
    ['Datasheet · circuit.pdf', 'PDF preview of circuit.pdf, page 1'],
    ['3D model · body.step', '3D preview of body.step'],
  ]) {
    await page.getByLabel('Preview file', { exact: true }).selectOption({ label });
    if (label.startsWith('3D')) {
      await page
        .locator('.model-stage canvas, .media-gallery [role=alert]')
        .waitFor({ timeout: 30000 });
      assert.equal(
        await page.locator('.media-gallery [role=alert]').count(),
        0,
        await page.locator('.media-gallery [role=alert]').allTextContents(),
      );
    }
    await page.getByRole('img', { name: accessible, exact: true }).waitFor({ timeout: 30000 });
  }
  await page.getByRole('button', { name: 'Reset 3D view', exact: true }).click();
  await page.getByRole('button', { name: 'Previous media', exact: true }).press('ArrowRight');
  await page.getByRole('img', { name: /^Preview of Product image / }).waitFor();
  assert.deepEqual(errors, []);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Select RP2040', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Select NE555 timer', exact: true }).check();
  await page.getByRole('button', { name: 'Mark out of stock', exact: true }).click();
  await page.getByRole('button', { name: 'Mark 2 out of stock', exact: true }).click();
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: 'Lock inventory', exact: true }).click();
  await page.getByLabel('Vault username', { exact: true }).fill('desktop-test');
  await page.getByLabel('Vault password', { exact: true }).fill('desktop-test-passphrase');
  await page.getByRole('button', { name: 'Unlock inventory', exact: true }).click();
  for (const [name, stock] of [
    ['RP2040', '0 pcs'],
    ['NE555 timer', 'Empty'],
    ['Desktop order A', '9 pcs'],
  ]) {
    await page
      .getByRole('row')
      .filter({ has: page.getByRole('checkbox', { name: `Select ${name}`, exact: true }) })
      .getByText(stock, { exact: true })
      .waitFor();
  }
  assert.equal(
    await page.getByRole('checkbox', { name: 'Select RP2040', exact: true }).isChecked(),
    false,
  );
  assert.deepEqual(errors, []);
  const nativeFootprint = 'QFN-56-1EP_7x7mm_P0.4mm_EP3.2x3.2mm';
  const nativeCAD =
    footprint.replace('Demo_2Pad', nativeFootprint).slice(0, -1) +
    '\n(model "${KICAD10_3DMODEL_DIR}/Package_DFN_QFN.3dshapes/Native_Shared.step"))';
  await app.evaluate(
    ({ ipcMain }, assets) => {
      global.__cadRequests = [];
      ipcMain.removeHandler('asset:fetch');
      ipcMain.handle('asset:fetch', (_, url) => {
        global.__cadRequests.push(url);
        if (url.endsWith('.kicad_mod'))
          return {
            name: 'footprint.kicad_mod',
            mime: 'text/plain',
            data: Array.from(Buffer.from(assets.footprint)),
          };
        if (url.endsWith('/Native_Shared.step'))
          return {
            name: 'Native_Shared.step',
            mime: 'application/octet-stream',
            data: assets.step,
          };
        throw new Error('Unexpected CAD asset URL');
      });
    },
    { footprint: nativeCAD, step: Array.from(step) },
  );
  await page.getByRole('button', { name: 'Edit RP2040', exact: true }).click();
  await page.getByRole('button', { name: /^Files & CAD/ }).click();
  await page.getByLabel('KiCad footprint candidate', { exact: true }).waitFor();
  assert.equal(
    await page.getByLabel('KiCad footprint candidate', { exact: true }).inputValue(),
    `Package_DFN_QFN:${nativeFootprint}`,
  );
  await page.getByRole('button', { name: 'Fetch footprint + 3D models', exact: true }).click();
  await page.getByText(/2 files ready/).waitFor();
  assert.equal(
    await page.getByLabel('Match quality for Native_Shared.step', { exact: true }).inputValue(),
    'library-exact',
  );
  await page.getByRole('button', { name: 'Save component', exact: true }).click();
  await page.getByRole('button', { name: /^Lock storage / }).click();
  await page.getByLabel('Vault username', { exact: true }).fill('desktop-test');
  await page.getByLabel('Vault password', { exact: true }).fill('desktop-test-passphrase');
  await page.getByRole('button', { name: 'Unlock inventory', exact: true }).click();
  await page.getByRole('button', { name: 'View media for RP2040', exact: true }).click();
  await page
    .getByLabel('Preview file', { exact: true })
    .selectOption({ label: '3D model · Native_Shared.step' });
  await page.getByRole('img', { name: '3D preview of Native_Shared.step', exact: true }).waitFor();
  await page.locator('.media-match').getByText('1:1 library match', { exact: true }).waitFor();
  assert.equal((await app.evaluate(() => global.__cadRequests)).length, 2);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await app.evaluate(
    ({ ipcMain }, assets) => {
      ipcMain.removeHandler('supplier:fetch');
      ipcMain.handle(
        'supplier:fetch',
        () =>
          '<script type="application/ld+json">{"@type":"Product","name":"RP2040","mpn":"RP2040","sku":"C2040","category":"Embedded/Microcontrollers","image":"https://cdn.example.com/component.png"}</script><a href="https://cdn.example.com/bulk-datasheet.pdf">Datasheet</a>',
      );
      ipcMain.removeHandler('asset:fetch');
      ipcMain.handle('asset:fetch', (_, url) => ({
        name: url.split('/').at(-1),
        mime: url.endsWith('.pdf')
          ? 'application/pdf'
          : url.endsWith('.png')
            ? 'image/png'
            : 'application/octet-stream',
        data: url.endsWith('.pdf')
          ? assets.pdf
          : url.endsWith('.png')
            ? assets.png
            : url.endsWith('.kicad_mod')
              ? Array.from(Buffer.from(assets.footprint))
              : assets.step,
      }));
    },
    { footprint: nativeCAD, step: Array.from(step), pdf: Array.from(pdf()), png: Array.from(png) },
  );
  await page.getByLabel('Select RP2040', { exact: true }).check();
  await page.getByRole('button', { name: 'Refresh categories', exact: true }).click();
  assert.equal(await page.getByLabel('Components to refresh').inputValue(), 'selected');
  await page.getByRole('button', { name: 'Refresh 1 component', exact: true }).click();
  await page.getByText(/Refresh finished. 1 updated/).waitFor();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.getByRole('button', { name: 'Refresh resources', exact: true }).click();
  await page.getByRole('button', { name: 'Refresh 1 component', exact: true }).click();
  await page.getByText(/Refresh finished. 1 updated/).waitFor();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.locator('.sidebar').getByRole('button', { name: 'Categories', exact: true }).click();
  await page.getByRole('button', { name: 'Lock inventory', exact: true }).click();
  await page.getByLabel('Vault username', { exact: true }).fill('desktop-test');
  await page.getByLabel('Vault password', { exact: true }).fill('desktop-test-passphrase');
  await page.getByRole('button', { name: 'Unlock inventory', exact: true }).click();
  assert.equal(
    await page
      .locator('.sidebar')
      .getByRole('button', { name: 'Categories', exact: true })
      .getAttribute('aria-expanded'),
    'false',
  );
  await page
    .getByRole('row')
    .filter({ has: page.getByLabel('Select RP2040', { exact: true }) })
    .getByText('0 pcs', { exact: true })
    .waitFor();
  await page.getByRole('button', { name: 'View media for RP2040', exact: true }).click();
  await page
    .getByLabel('Preview file', { exact: true })
    .selectOption({ label: 'Datasheet · bulk-datasheet.pdf' });
  await page.getByRole('img', { name: /PDF preview of .*page 1/ }).waitFor();
  await page.getByText('Page 1 / 2', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  await page.getByRole('button', { name: 'Lock inventory', exact: true }).click();
  await page.reload();
  await page.getByRole('button', { name: 'Switch to light mode', exact: true }).waitFor();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  await page.getByRole('button', { name: 'Switch to light mode', exact: true }).click();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
  assert.deepEqual(errors, []);
  console.log(
    'Desktop smoke passed: secure renderer, encrypted save, autosave, backup, external-change protection, BOM deduction and receipt, manual supplier refresh, embedded supplier images, warning preferences, physical count confidence, duplicate cleanup, repeat-order prevention, import-history removal without stock changes, lock and reopen, media navigation, KiCad/PDF/STEP previews, selected exact/approximate stock cleared and reopened, KiCad footprint/model bundle with persistent match labels and combined storage locking, selected bulk category/resource refresh with offline PDFs, persisted collapsible sidebar, dark mode throughout with persistence after lock and reload.',
  );
} catch (error) {
  if (process.env.GITHUB_ACTIONS === 'true') {
    const message = (error.stack || String(error))
      .replaceAll('%', '%25')
      .replaceAll('\r', '%0D')
      .replaceAll('\n', '%0A');
    console.error(`::error::${message}`);
  }
  throw error;
} finally {
  await app?.close();
  await rm(dir, { recursive: true, force: true });
}
