/// <reference types="vitest" />
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    exclude: ['node_modules', 'src-tauri'],
    // Mock Tauri APIs by default
    alias: {
      '@tauri-apps/api/core': path.resolve(__dirname, './src/test/mocks/tauri-core.ts'),
      '@tauri-apps/api': path.resolve(__dirname, './src/test/mocks/tauri.ts'),
      '@tauri-apps/plugin-sql': path.resolve(__dirname, './src/test/mocks/tauri-sql.ts'),
    },
  },
});
