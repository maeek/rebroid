import type { Config } from 'jest';

// The console harness (seam 2): suites named *.console-integration.ts run in a
// container next to a libvirtd with the QEMU driver. Use
// `pnpm test:console-integration` from the repository root, never `pnpm test`.
const config: Config = {
  maxWorkers: 1,
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  testRegex: '.*\\.console-integration\\.ts$',
  testTimeout: 180_000,
  transform: {
    '^.+\\.ts$': ['ts-jest', { diagnostics: { ignoreCodes: [151002] } }],
  },
  testEnvironment: 'node',
  testEnvironmentOptions: {
    customExportConditions: ['@rebroid/source', 'node', 'node-addons'],
  },
};

export default config;
