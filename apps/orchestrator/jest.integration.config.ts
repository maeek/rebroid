import type { Config } from 'jest';

// Integration suites need containers: run them through their own scripts, such
// as `pnpm test:libvirt-adapter`, never through `pnpm test`.
const config: Config = {
  maxWorkers: 1,
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  testRegex: '.*\\.integration\\.ts$',
  testTimeout: 60_000,
  transform: {
    '^.+\\.ts$': ['ts-jest', { diagnostics: { ignoreCodes: [151002] } }],
  },
  testEnvironment: 'node',
  testEnvironmentOptions: {
    customExportConditions: ['@rebroid/source', 'node', 'node-addons'],
  },
};

export default config;
