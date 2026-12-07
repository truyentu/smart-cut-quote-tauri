/// <reference types="vitest" />
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'path';
import { fileURLToPath } from 'node:url';

const configDir = path.dirname(fileURLToPath(import.meta.url));

const reactAliases = {
  'react/jsx-runtime': path.resolve(configDir, './node_modules/react/jsx-runtime.js'),
  'react/jsx-dev-runtime': path.resolve(configDir, './node_modules/react/jsx-dev-runtime.js'),
  'react-dom/client': path.resolve(configDir, './node_modules/react-dom/client.js'),
  'react-dom/server.browser': path.resolve(configDir, './node_modules/react-dom/server.browser.js'),
  'react-dom/server.node': path.resolve(configDir, './node_modules/react-dom/server.node.js'),
  'react-dom/server': path.resolve(configDir, './node_modules/react-dom/server.node.js'),
  'react-dom/test-utils': path.resolve(configDir, './node_modules/react-dom/test-utils.js'),
  'react-dom': path.resolve(configDir, './node_modules/react-dom/index.js'),
  'react': path.resolve(configDir, './node_modules/react/index.js'),
  'react-router-dom': path.resolve(configDir, '../node_modules/react-router-dom/dist/index.mjs'),
  'react-router/dom': path.resolve(configDir, '../node_modules/react-router/dist/development/dom-export.mjs'),
  'react-router': path.resolve(configDir, '../node_modules/react-router/dist/development/index.mjs'),
};

export default defineConfig({
  plugins: [react()],
  resolve: {
    dedupe: ['react', 'react-dom', 'zustand'],
    alias: {
      '@': path.resolve(configDir, './src'),
      '@smart-cut/core': path.resolve(configDir, '../packages/core/src'),
      ...reactAliases,
    },
  },
  test: {
    maxWorkers: 2,
    server: {
      deps: {
        inline: ['zustand', /react-router/, /@mui\/x-data-grid/],
      },
    },
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    exclude: ['node_modules', 'src-tauri'],
    // Mock Tauri APIs by default
    alias: {
      ...reactAliases,
      '@tauri-apps/api/core': path.resolve(configDir, './src/test/mocks/tauri-core.ts'),
      '@tauri-apps/api/event': path.resolve(configDir, './src/test/mocks/tauri.ts'),
      '@tauri-apps/api/webview': path.resolve(configDir, './src/test/mocks/tauri.ts'),
      '@tauri-apps/api': path.resolve(configDir, './src/test/mocks/tauri.ts'),
      '@tauri-apps/plugin-sql': path.resolve(configDir, './src/test/mocks/tauri-sql.ts'),
    },
  },
});
