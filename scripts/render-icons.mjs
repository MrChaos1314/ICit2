import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';

// The SVG is the source of truth for both the app brand and its installed icons.
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: process.getuid?.() === 0 ? ['--no-sandbox'] : [],
});
try {
  const svg = await readFile('public/icon.svg', 'utf8');
  for (const [filename, size] of [
    ['icon.png', 512],
    ['icon-512.png', 512],
    ['icon-192.png', 192],
  ]) {
    const page = await browser.newPage({
      viewport: { width: size, height: size },
      deviceScaleFactor: 1,
    });
    await page.setContent(
      `<style>html,body{margin:0;background:transparent}svg{display:block;width:100vw;height:100vh}</style>${svg}`,
    );
    await page.screenshot({ path: `public/${filename}`, omitBackground: true });
    await page.close();
  }
} finally {
  await browser.close();
}
