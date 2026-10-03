import { readdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const files = (await readdir('dist', { recursive: true })).filter(
  (f) => /\.(html|js|mjs|css|wasm|svg|png|webmanifest|txt)$/.test(f) && f !== 'sw.js',
);
const hash = createHash('sha256');
for (const f of files) hash.update(await readFile(`dist/${f}`));
const cache = `icit2-${hash.digest('hex').slice(0, 16)}`;
await writeFile(
  'dist/sw.js',
  `const CACHE=${JSON.stringify(cache)};const FILES=${JSON.stringify(files.map((f) => './' + f))};
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES))));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('icit2-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||new URL(e.request.url).origin!==self.location.origin)return;const key=e.request.mode==='navigate'?'./index.html':e.request;e.respondWith(caches.open(CACHE).then(c=>c.match(key,{ignoreVary:true})).then(hit=>hit||fetch(e.request)))});`,
);
console.log('Offline app shell generated.');
