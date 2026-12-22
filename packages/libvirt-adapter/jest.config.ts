import type { Config } from 'jest';

const config: Config = {
  maxWorkers: 4,
  workerIdleMemoryLimit: '1GB',
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  testRegex: '.*\\.spec\\.ts$',
  transform: {
    // ts-jest type-checks each file. Its hybrid-module warning targets ESM
    // output; this CommonJS package emits CommonJS under module node20.
    '^.+\\.ts$': ['ts-jest', { diagnostics: { ignoreCodes: [151002] } }],
  },
  testEnvironment: 'node',
  // Resolve workspace packages to their TypeScript source so tests need no build.
  testEnvironmentOptions: {
    customExportConditions: ['@rebroid/source', 'node', 'node-addons'],
  },
};

export default config;
