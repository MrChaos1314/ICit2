import { test, expect } from '@playwright/test';

async function create(page) {
  await page.getByLabel('Vault username', { exact: true }).fill('appearance-user');
  await page.getByLabel('Choose a password', { exact: true }).fill('appearance-password-123');
  await page.getByLabel('Confirm password', { exact: true }).fill('appearance-password-123');
  await page.getByLabel('Include four clearly labeled example components').check();
  await page.getByRole('button', { name: 'Create encrypted inventory' }).click();
  await expect(page.getByRole('button', { name: 'Edit RP2040', exact: true })).toBeVisible();
}
async function unlock(page) {
  await page.getByLabel('Vault username', { exact: true }).fill('appearance-user');
  await page.getByLabel('Vault password', { exact: true }).fill('appearance-password-123');
  await page.getByRole('button', { name: 'Unlock inventory', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Edit RP2040', exact: true })).toBeVisible();
}
const dimensions = (page) =>
  page.locator('.sidebar').evaluate((sidebar) => ({
    outer: sidebar.getBoundingClientRect().width,
    inner: sidebar.clientWidth,
    heading: sidebar.querySelector('.sidebar-group-toggle').getBoundingClientRect().width,
    logo: sidebar.querySelector('.brand-icon').getBoundingClientRect().width,
    main: document.querySelector('.main-area').getBoundingClientRect().x,
    overflows: sidebar.scrollHeight > sidebar.clientHeight,
  }));

test('collapsing sidebar groups keeps menu, logo and workspace widths stable with classic scrollbars', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await create(page);
  // Headless Chromium normally uses overlay scrollbars. Force a real gutter.
  await page.addStyleTag({
    content: '.sidebar { scrollbar-width: auto; } .sidebar::-webkit-scrollbar { width: 12px; }',
  });
  const sidebar = page.locator('.sidebar');
  const groups = ['Categories', 'My workbench LOCAL', 'Library tools'];
  for (const width of [1440, 390]) {
    if (width === 390) {
      await page.setViewportSize({ width, height: 844 });
      await page.getByRole('button', { name: 'Open menu', exact: true }).click();
    }
    const before = await dimensions(page);
    expect(before.overflows).toBe(true);
    expect(before.inner).toBeLessThan(before.outer);
    for (const name of groups) {
      await sidebar.getByRole('button', { name, exact: true }).click();
      const after = await dimensions(page);
      expect({ ...after, overflows: true }).toEqual(before);
    }
    expect((await dimensions(page)).overflows).toBe(false);
    for (const name of groups) await sidebar.getByRole('button', { name, exact: true }).click();
    expect(await dimensions(page)).toEqual(before);
  }
});

test('dark mode covers the lock screen, inventory and dialogs and persists through offline reload and unlock', async ({
  page,
  context,
}) => {
  const errors = [],
    external = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => {
    if (r.url().startsWith('https:')) external.push(r.url());
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByRole('button', { name: 'Switch to dark mode', exact: true }).click();
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
  await expect(page.locator('.gate-form-wrap')).toHaveCSS('background-color', 'rgb(17, 25, 22)');
  await expect(page.locator('.segmented button.active')).toHaveCSS(
    'background-color',
    'rgb(37, 57, 35)',
  );
  await page.screenshot({ path: 'test-results/dark-lock-screen.png', fullPage: true });
  await create(page);
  await expect(page.locator('.inventory-panel')).toHaveCSS('background-color', 'rgb(26, 37, 32)');
  await expect(page.locator('.component-title strong').first()).toHaveCSS(
    'color',
    'rgb(228, 234, 223)',
  );
  await page.screenshot({ path: 'test-results/dark-inventory-desktop.png', fullPage: true });
  await page.getByRole('button', { name: 'Edit RP2040', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCSS('background-color', 'rgb(26, 37, 32)');
  await expect(page.getByLabel('Component name *', { exact: true })).toHaveCSS(
    'background-color',
    'rgb(24, 34, 29)',
  );
  await page.screenshot({ path: 'test-results/dark-component-editor.png', fullPage: true });
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Refresh resources', exact: true }).click();
  await expect(page.getByLabel('Components to refresh')).toHaveCSS('color-scheme', 'dark');
  await page.screenshot({ path: 'test-results/dark-resource-refresh.png', fullPage: true });
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise((resolve) =>
        navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }),
      );
  });
  await page.getByRole('button', { name: 'Lock inventory', exact: true }).click();
  await context.setOffline(true);
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'Switch to light mode', exact: true }),
  ).toBeVisible();
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
  await unlock(page);
  await expect(
    page.getByRole('row').filter({ has: page.getByLabel('Select RP2040', { exact: true }) }),
  ).toContainText('12 pcs');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'test-results/dark-inventory-mobile.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Switch to light mode', exact: true }).click();
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'light');
  await expect(page.locator('.inventory-panel')).toHaveCSS(
    'background-color',
    'rgb(255, 255, 255)',
  );
  await page.getByRole('button', { name: 'Lock inventory', exact: true }).click();
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'Switch to dark mode', exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
  expect(external).toEqual([]);
});

test('the saved theme applies before React loads and changes sync between local tabs', async ({
  browser,
}) => {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    await page.goto('/');
    await page.getByRole('button', { name: 'Switch to dark mode', exact: true }).click();
    // Hold the app bundle to verify the saved appearance is applied by the early script.
    let resume;
    const gate = new Promise((resolve) => {
      resume = resolve;
    });
    const route = async (r) => {
      await gate;
      await r.continue();
    };
    await page.route('**/assets/index-*.js', route);
    try {
      await page.goto('/', { waitUntil: 'commit' });
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      await expect(page.getByRole('button')).toHaveCount(0);
    } finally {
      resume();
    }
    await expect(
      page.getByRole('button', { name: 'Switch to light mode', exact: true }),
    ).toBeVisible();
    await page.unroute('**/assets/index-*.js', route);
    const other = await context.newPage();
    await other.goto('/');
    await expect(
      other.getByRole('button', { name: 'Switch to light mode', exact: true }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Switch to light mode', exact: true }).click();
    await expect(
      other.getByRole('button', { name: 'Switch to dark mode', exact: true }),
    ).toBeVisible();
    await other.getByRole('button', { name: 'Switch to dark mode', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  } finally {
    await context.close();
  }
});
