import { _electron as electron } from 'playwright';
import { mkdtemp, readFile, writeFile, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const folder = await mkdtemp(path.join(tmpdir(), 'icit2-startup-smoke-'));
const profile = path.join(folder, 'profile');
const file = path.join(folder, 'shared inventory.icit');
let app;
const launch = async () => {
  app = await electron.launch({
    chromiumSandbox: process.getuid?.() !== 0,
    executablePath: process.env.ICIT2_DESKTOP_BINARY || undefined,
    args: [
      ...(process.env.ICIT2_DESKTOP_BINARY ? [] : ['.']),
      `--user-data-dir=${profile}`,
      ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []),
    ],
  });
  return app.firstWindow();
};
const unlock = async (page) => {
  await page.getByLabel('Vault username', { exact: true }).fill('startup-test');
  await page.getByLabel('Vault password', { exact: true }).fill('startup-test-passphrase');
  await page.getByRole('button', { name: 'Unlock inventory', exact: true }).click();
  await page.getByRole('heading', { name: 'Everything on your bench.' }).waitFor();
};
const saveFinished = async (page) =>
  page.waitForFunction(
    () =>
      [...document.querySelectorAll('button')].find(
        (b) => b.getAttribute('aria-label') === 'Add one RP2040',
      )?.disabled === false,
  );
try {
  let page = await launch();
  await page.getByLabel('Vault username', { exact: true }).fill('startup-test');
  await page.getByLabel('Choose a password', { exact: true }).fill('startup-test-passphrase');
  await page.getByLabel('Confirm password', { exact: true }).fill('startup-test-passphrase');
  await page.getByLabel('Include four clearly labeled example components').check();
  await page.getByRole('button', { name: 'Create encrypted inventory' }).click();
  await page.getByRole('heading', { name: 'Everything on your bench.' }).waitFor();
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
  }, file);
  await page.getByLabel('Save encrypted inventory').click();
  await page.getByText('Encrypted inventory saved.', { exact: true }).waitFor();
  const initial = await readFile(file);
  await page.getByRole('button', { name: 'Lock inventory', exact: true }).click();
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filePath] });
  }, file);
  await page.getByRole('button', { name: 'Choose .icit file', exact: true }).click();
  await page.getByLabel('Open this file automatically on this device').check();
  await page.getByRole('button', { name: 'Unlock inventory', exact: true }).waitFor();
  // Wait for the setting to finish saving before ending the process.
  await page.waitForFunction(() => !document.querySelector('input[type=checkbox]')?.disabled);
  assert.deepEqual(JSON.parse(await readFile(path.join(profile, 'startup-vault.json'), 'utf8')), {
    path: file,
  });
  await app.close();
  app = null;

  // Fresh process: read the actual file, require credentials, and keep autosave bound.
  page = await launch();
  await page.getByText(file, { exact: true }).waitFor();
  assert.equal(
    await page.getByLabel('Open this file automatically on this device').isChecked(),
    true,
  );
  assert.equal(await page.getByLabel('Vault password', { exact: true }).inputValue(), '');
  await unlock(page);
  await page.getByRole('button', { name: 'Add one RP2040' }).click();
  await page
    .getByRole('row')
    .filter({ has: page.getByRole('button', { name: 'Edit RP2040' }) })
    .getByText('13 pcs', { exact: true })
    .waitFor();
  await saveFinished(page);
  let changed = await readFile(file);
  assert.notDeepEqual(changed, initial);
  assert.deepEqual(await readFile(`${file}.bak`), initial);
  await page.getByRole('button', { name: 'Lock inventory', exact: true }).click();
  await page.getByText(file, { exact: true }).waitFor();
  await unlock(page);
  await page
    .getByRole('row')
    .filter({ has: page.getByRole('button', { name: 'Edit RP2040' }) })
    .getByText('13 pcs', { exact: true })
    .waitFor();
  // Comparing a second file must not rebind the native autosave destination.
  const otherFile = path.join(folder, 'other inventory.icit');
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
  }, otherFile);
  await page.getByRole('button', { name: 'Sync & export', exact: true }).click();
  await page.getByRole('button', { name: 'Export encrypted .icit file' }).click();
  await page
    .getByRole('dialog')
    .getByText(/Autosave stays on/)
    .waitFor();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  assert.deepEqual(await readFile(otherFile), changed);
  await writeFile(otherFile, initial);
  await page.getByRole('button', { name: 'Compare inventories', exact: true }).click();
  await page.getByLabel('Other inventory (.icit)', { exact: true }).setInputFiles(otherFile);
  await page.getByLabel('Other file username').fill('startup-test');
  await page.getByLabel('Other file password').fill('startup-test-passphrase');
  await page.getByRole('button', { name: 'Open for comparison', exact: true }).click();
  await page.getByText('These files are copies of the same inventory.', { exact: false }).waitFor();
  const comparisonRow = page.locator('.comparison-table tbody tr').filter({ hasText: 'RP2040' });
  await comparisonRow.getByText('13 pcs', { exact: true }).waitFor();
  await comparisonRow.getByText('12 pcs', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Close dialog' }).click();
  await page.getByRole('button', { name: 'Add one RP2040' }).click();
  await saveFinished(page);
  const beforeAutosave = changed;
  changed = await readFile(file);
  assert.notDeepEqual(changed, beforeAutosave);
  assert.deepEqual(await readFile(otherFile), initial);
  assert.deepEqual(JSON.parse(await readFile(path.join(profile, 'startup-vault.json'), 'utf8')), {
    path: file,
  });
  await app.close();
  app = null;

  // A changed shared copy wins on startup, while different recovery bytes are backed up.
  await writeFile(file, initial);
  page = await launch();
  await page.getByText(file, { exact: true }).waitFor();
  await unlock(page);
  await page
    .getByRole('row')
    .filter({ has: page.getByRole('button', { name: 'Edit RP2040' }) })
    .getByText('12 pcs', { exact: true })
    .waitFor();
  const backups = await readdir(path.join(profile, 'startup-recovery'));
  assert.equal(backups.length, 1);
  assert.deepEqual(await readFile(path.join(profile, 'startup-recovery', backups[0])), changed);
  assert.deepEqual(await readFile(file), initial);
  // A concurrent edit must not change protection or create a plaintext recovery copy.
  const button = (name) => page.getByRole('button', { name, exact: true });
  await button('Sync & export').click();
  await button('Security').click();
  await button('Remove password').click();
  await page.getByLabel('Current vault username').fill('startup-test');
  await page.getByLabel('Current password').fill('startup-test-passphrase');
  await writeFile(file, changed);
  await button('Remove password and save').click();
  await page.getByRole('alert').filter({ hasText: 'changed on disk' }).waitFor();
  assert.deepEqual(await readFile(file), changed);
  await button('Done').click();
  await button('Lock inventory').click();
  await page.getByText(file, { exact: true }).waitFor();
  await button('Download encrypted recovery copy').waitFor();
  await unlock(page);
  await button('Sync & export').click();
  await button('Security').click();
  await button('Remove password').click();
  await page.getByLabel('Current vault username').fill('startup-test');
  await page.getByLabel('Current password').fill('startup-test-passphrase');
  await button('Remove password and save').click();
  await page.getByText(/Password removed/).waitFor();
  const plain = await readFile(file);
  assert.equal(plain.subarray(0, 8).toString(), 'ICIT2PL1');
  assert.ok(plain.includes(Buffer.from('RP2040')));
  assert.deepEqual(await readFile(file + '.bak'), changed);
  await app.close();
  app = null;
  page = await launch();
  await page.getByText(file, { exact: true }).waitFor();
  assert.equal(await page.getByLabel('Vault password', { exact: true }).count(), 0);
  await button('Open without password').click();
  await button('Add one RP2040').click();
  await saveFinished(page);
  assert.deepEqual(await readFile(file + '.bak'), plain);
  assert.equal((await readFile(file)).subarray(0, 8).toString(), 'ICIT2PL1');
  await button('Sync & export').click();
  await button('Security').click();
  await page.getByLabel('New vault username').fill('startup-test');
  await page
    .getByLabel('New password (12+ characters)', { exact: true })
    .fill('startup-test-passphrase');
  await page.getByLabel('Confirm new password').fill('startup-test-passphrase');
  await button('Enable password protection').click();
  await page.getByText(/Password protection enabled/).waitFor();
  for (const name of [file, file + '.bak']) {
    const encrypted = await readFile(name);
    assert.equal(encrypted.subarray(0, 8).toString(), 'ICIT2DB1');
    assert.ok(!encrypted.includes(Buffer.from('RP2040')));
  }
  await button('Done').click();
  await button('Lock inventory').click();
  await button('Download encrypted recovery copy').waitFor();
  await unlock(page);
  await page
    .getByRole('row')
    .filter({ has: button('Edit RP2040') })
    .getByText('15 pcs', { exact: true })
    .waitFor();
  await app.close();
  app = null;

  // A missing sync file must not be recreated or silently replaced from recovery.
  await rm(file);
  page = await launch();
  await page.getByRole('alert').filter({ hasText: 'startup inventory is unavailable' }).waitFor();
  await page.getByText('Using local recovery:', { exact: false }).waitFor();
  await unlock(page);
  await page.getByRole('button', { name: 'Add one RP2040' }).click();
  await saveFinished(page);
  await assert.rejects(readFile(file), { code: 'ENOENT' });
  await page.getByRole('button', { name: 'Lock inventory', exact: true }).click();
  await page.getByRole('button', { name: 'Forget startup file' }).click();
  await page.getByRole('button', { name: 'Forget startup file' }).waitFor({ state: 'hidden' });
  await page.waitForFunction(() => !document.querySelector('.gate-form button.primary')?.disabled);
  assert.deepEqual(JSON.parse(await readFile(path.join(profile, 'startup-vault.json'), 'utf8')), {
    path: null,
  });
  console.log(
    'Startup smoke passed: file selection, autosave and backup, comparison, external edit protection, preserved recovery, password removal and re-enabling, restart without credentials, unavailable sync folder, and disabling startup.',
  );
} catch (error) {
  if (process.env.GITHUB_ACTIONS === 'true')
    console.error(
      '::error::' +
        (error.stack || String(error))
          .replaceAll('%', '%25')
          .replaceAll('\r', '%0D')
          .replaceAll('\n', '%0A'),
    );
  throw error;
} finally {
  await app?.close();
  await rm(folder, { recursive: true, force: true });
}
