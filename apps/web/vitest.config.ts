import path from 'node:path'
import { defaultClientConditions, defaultServerConditions } from 'vite'
import { defineConfig } from 'vitest/config'

const src = path.resolve(__dirname, 'src')

// Resolve @rebroid/core to its TypeScript source so tests need no package build.
const sourceCondition = '@rebroid/source'

export default defineConfig({
  resolve: {
    alias: {
      '@': src,
      'server-only': path.resolve(src, 'test/server-only.ts')
    },
    conditions: [sourceCondition, ...defaultClientConditions]
  },
  ssr: { resolve: { conditions: [sourceCondition, ...defaultServerConditions] } },
  test: {
    maxWorkers: 4,
    // Reuse workers and environments across test files; `src/test/shared-worker-setup.ts` resets what files share.
    isolate: false,
    mockReset: true,
    // Its telemetry package names a build for bundlers, which Node cannot load by itself.
    server: { deps: { inline: [/@modelcontextprotocol/, /@opentelemetry\/api/] } },
    coverage: {
      provider: 'v8',
      reporter: ['json-summary', 'lcov', 'text'],
      include: ['src/**/*.{js,jsx,ts,tsx}'],
      exclude: ['src/**/*.d.ts', 'src/test/**'],
      // A few points under the measured totals (about 69/63/61/71), so coverage cannot quietly erode.
      thresholds: {
        statements: 65,
        branches: 60,
        functions: 58,
        lines: 68
      }
    },
    projects: [
      {
        extends: true,
        test: {
          name: 'server',
          include: ['src/{app,server}/**/*.spec.{ts,tsx}'],
          environment: 'node',
          setupFiles: ['./src/test/shared-worker-setup.ts']
        }
      },
      {
        extends: true,
        test: {
          name: 'client',
          include: ['src/{components,features,hooks,i18n,lib,shared}/**/*.spec.{ts,tsx}'],
          environment: 'jsdom',
          environmentOptions: { jsdom: { url: 'https://localhost:3000/' } },
          setupFiles: ['./src/test/shared-worker-setup.ts', './src/setup-tests.tsx']
        }
      }
    ]
  }
})
