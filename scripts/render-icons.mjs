import { chromium } from 'playwright';
import { readFile, writeFile } from 'node:fs/promises';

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
    ['icon.ico', 256],
  ]) {
    const page = await browser.newPage({
      viewport: { width: size, height: size },
      deviceScaleFactor: 1,
    });
    await page.setContent(
      `<style>html,body{margin:0;background:transparent}svg{display:block;width:100vw;height:100vh}</style>${svg}`,
    );
    const png = await page.screenshot({ type: 'png', omitBackground: true });
    if (filename.endsWith('.ico')) {
      // ICO supports a PNG image payload; zero width/height bytes represent 256 pixels.
      const header = Buffer.alloc(22);
      header.writeUInt16LE(1, 2);
      header.writeUInt16LE(1, 4);
      header.writeUInt16LE(1, 10);
      header.writeUInt16LE(32, 12);
      header.writeUInt32LE(png.length, 14);
      header.writeUInt32LE(22, 18);
      await writeFile(`public/${filename}`, Buffer.concat([header, png]));
    } else await writeFile(`public/${filename}`, png);
    await page.close();
  }
} finally {
  await browser.close();
}
