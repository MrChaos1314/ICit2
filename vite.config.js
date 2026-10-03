import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  base: './',
  worker: { format: 'es' },
  plugins: [
    react(),
    {
      name: 'dev-csp',
      apply: 'serve',
      transformIndexHtml(html) {
        return html.replace(
          "script-src 'self' 'wasm-unsafe-eval'",
          "script-src 'self' 'wasm-unsafe-eval' 'unsafe-inline'",
        );
      },
    },
  ],
  server: { strictPort: true },
  test: { environment: 'node', include: ['tests/**/*.test.{js,cjs}'] },
});
