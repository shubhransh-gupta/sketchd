/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { sketchdApiMiddleware } from './vite-plugin-api.js';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const isGitHubPages = process.env.GITHUB_PAGES === 'true';

  // Make storage env vars available to dev API middleware without coercing undefined to 'undefined'
  for (const key of ['BLOB_READ_WRITE_TOKEN', 'GITHUB_TOKEN', 'GITHUB_REPO', 'GITHUB_BRANCH', 'SITE_URL'] as const) {
    const value = env[key] || process.env[key];
    if (value) {
      process.env[key] = value;
    }
  }

  return {
    base: isGitHubPages ? '/sketchd/' : '/',
    plugins: [
      react(),
      {
        name: 'sketchd-api',
        configureServer(server) {
          server.middlewares.use(sketchdApiMiddleware());
        },
      },
    ],
    define: {
      'import.meta.env.VITE_SITE_URL': JSON.stringify(
        env.VITE_SITE_URL || process.env.VITE_SITE_URL || '',
      ),
      'import.meta.env.VITE_DRAWINGS_RAW_BASE': JSON.stringify(
        env.VITE_DRAWINGS_RAW_BASE || process.env.VITE_DRAWINGS_RAW_BASE || '',
      ),
      'import.meta.env.VITE_GITHUB_REPO': JSON.stringify(
        env.VITE_GITHUB_REPO || 'shubhransh-gupta/sketchd',
      ),
      'import.meta.env.VITE_API_URL': JSON.stringify(
        env.VITE_API_URL || process.env.VITE_API_URL || '',
      ),
    },
    test: {
      globals: true,
      environment: 'jsdom',
      setupFiles: './src/test/setup.ts',
    },
    server: {
      port: 5173,
    },
  };
});
