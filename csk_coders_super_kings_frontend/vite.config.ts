/// <reference types="vitest/config" />
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, loadEnv } from 'vite';

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // Dev-server settings live in .env / .env.local (see .env.example)
  const vars = loadEnv(mode, process.cwd(), 'VITE_');
  const apiBase = vars.VITE_API_BASE ?? '/api';
  const proxyTarget = vars.VITE_API_PROXY_TARGET ?? 'http://localhost:4000';
  const port = Number(vars.VITE_DEV_PORT ?? 3000);
  const base = vars.VITE_BASE_PATH || '/';

  return {
    base,
    // Keep the dep-optimizer cache out of the project folder: when the repo lives in a
    // synced folder (OneDrive/Dropbox), the sync client locks node_modules/.vite and
    // Vite fails with "EPERM: operation not permitted, rmdir ...\.vite\deps".
    cacheDir: join(tmpdir(), 'vite-cache', 'spendwise-web'),
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    server: {
      port,
      // Same-origin /api calls reach the backend (MSW answers first when it is on)
      proxy: { [apiBase]: { target: proxyTarget, changeOrigin: true } },
    },
    build: {
      rolldownOptions: {
        output: {
          // Large libraries get their own long-cached chunks
          codeSplitting: {
            groups: [
              {
                name: 'vendor-react',
                test: /node_modules[\\/](react|react-dom|react-router|react-router-dom|@remix-run|scheduler)[\\/]/,
              },
              {
                name: 'vendor-ui',
                test: /node_modules[\\/](@radix-ui|lucide-react|sonner|@tanstack)[\\/]/,
              },
              {
                name: 'vendor-forms',
                test: /node_modules[\\/](zod|react-hook-form|@hookform)[\\/]/,
              },
            ],
          },
        },
      },
    },
    test: {
      environment: 'jsdom',
      environmentOptions: { jsdom: { url: 'http://localhost:3000' } },
      globals: true,
      setupFiles: './src/test/setup.ts',
      css: false,
      // Page tests click through whole flows; with every file running at once 5 s is too tight on a busy machine
      testTimeout: 15000,
      hookTimeout: 15000,
      // Same reason as cacheDir above: keep Vitest's module cache out of synced folders
      fsModuleCachePath: join(tmpdir(), 'vite-cache', 'spendwise-web-vitest'),
    },
  };
});
