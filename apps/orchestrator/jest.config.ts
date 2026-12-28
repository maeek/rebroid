import type { Config } from 'jest';

const config: Config = {
  maxWorkers: 4,
  // Each worker keeps a TypeScript program and every module it loaded; recycle one that grows past this
  // between test files, so the suite stays within a few GB.
  workerIdleMemoryLimit: '1GB',
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  testRegex: '.*\\.spec\\.ts$',
  transform: {
    // Compiles each file alone: `pnpm typecheck` checks the types, and a
    // TypeScript program in every worker costs 20 seconds and over 1 GB. The
    // ignored hybrid-module warning targets ESM output; this CommonJS package
    // emits CommonJS under module node20.
    '^.+\\.ts$': [
      'ts-jest',
      {
        tsconfig: '<rootDir>/tsconfig.spec.json',
        diagnostics: { ignoreCodes: [151002] },
      },
    ],
  },
  collectCoverageFrom: [
    'src/**/*.ts',
    '!src/main.ts',
    '!src/**/*.module.ts',
    '!src/database/migrations/**/*.ts',
  ],
  coverageDirectory: './coverage',
  testEnvironment: 'node',
  // Resolve @rebroid/core to its TypeScript source so tests need no package build.
  testEnvironmentOptions: {
    customExportConditions: ['@rebroid/source', 'node', 'node-addons'],
  },
};

export default config;
