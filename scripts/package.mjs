import { packager } from '@electron/packager';
const platform =
  process.argv.find((a) => a.startsWith('--platform='))?.split('=')[1] || process.platform;
const output = await packager({
  dir: '.',
  name: 'ICit2',
  platform,
  arch: process.arch,
  out: 'release',
  overwrite: true,
  asar: true,
  prune: false,
  icon: 'public/icon',
  appBundleId: 'org.icit2.inventory',
  appCategoryType: 'public.app-category.productivity',
  ignore: [
    /^\/(?:node_modules|src|tests|docs|examples|scripts|vendor|release|test-results|playwright-report|\.git)(?:\/|$)/,
    /^\/\.(?:gitignore|gitattributes)/,
    /^\/(?:package-lock\.json|vite\.config\.js|playwright\.config\.js|README\.md|index\.html)$/,
  ],
});
console.log(`Packaged ICit2: ${output.join(', ')}`);
