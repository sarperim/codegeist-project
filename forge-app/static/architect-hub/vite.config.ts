import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// `npm run dev:mock` swaps @forge/bridge for a local fake so the Hub can be
// previewed in a normal browser. Production builds never use the alias.
const useMockBridge = process.env.SG_MOCK_BRIDGE === '1';

export default defineConfig({
  plugins: [react()],
  base: './',
  resolve: useMockBridge
    ? {
        alias: {
          '@forge/bridge': fileURLToPath(new URL('./src/dev/mockBridge.ts', import.meta.url)),
        },
      }
    : undefined,
  server: { port: 5178, strictPort: true },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
