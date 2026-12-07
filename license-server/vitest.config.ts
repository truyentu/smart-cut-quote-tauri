import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const rootDir = dirname(fileURLToPath(import.meta.url));

export default defineConfig(async () => {
  const { cloudflareTest, readD1Migrations } = await import('@cloudflare/vitest-pool-workers');

  return {
    plugins: [
      cloudflareTest({
        wrangler: {
          configPath: resolve(rootDir, 'wrangler.toml'),
        },
        miniflare: {
          bindings: {
            ED25519_PRIVATE_KEY: 'MC4CAQAwBQYDK2VwBCIEIJ1hsZ3v/VpguoRK9JLsLMREScVpezJpGXA7rAMcrn9g',
            ADMIN_SECRET: 'test-admin-secret',
            LEASE_SECONDS: process.env.LEASE_SECONDS ?? '604800',
          },
        },
      }),
    ],
    test: {
      include: ['test/**/*.test.ts'],
      setupFiles: ['./test/setup.ts'],
      provide: {
        d1Migrations: await readD1Migrations(resolve(rootDir, 'migrations')),
      },
    },
  };
});
