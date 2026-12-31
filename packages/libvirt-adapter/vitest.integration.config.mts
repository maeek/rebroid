import { defineConfig } from 'vitest/config';

// Suites that need containers: run them through `pnpm test:libvirt-adapter` and
// `pnpm test:console-integration` from the repository root, never `pnpm test`.
export default defineConfig({
  ssr: { resolve: { conditions: ['@rebroid/source', 'node'] } },
  test: {
    include: ['src/**/*integration.ts'],
    fileParallelism: false,
    testTimeout: 180_000,
    hookTimeout: 180_000,
  },
});
