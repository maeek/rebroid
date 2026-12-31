import path from 'node:path';
import { defaultClientConditions, defaultServerConditions } from 'vite';
import { defineConfig } from 'vitest/config';

// One run for every workspace: `pnpm vitest run packages/core`, `pnpm vitest run --project web`.
const web = path.resolve(import.meta.dirname, 'apps/web/src');
// Workspace packages resolve to their TypeScript source, so no test needs a build.
const sourceCondition = '@rebroid/source';

const sharedModules = './test/shared-modules.ts';
const noDiskFlush = './test/no-disk-flush.ts';
// Last, because the hooks of the last setup file run first after a test: the others need the real clock.
const cleanUp = './test/clean-up.ts';
const webSetup = './apps/web/src/test/shared-worker-setup.ts';

const webTest = {
  restoreMocks: true,
  mockReset: true,
  // Its telemetry package names a build for bundlers, which Node cannot load by itself.
  server: { deps: { inline: [/@modelcontextprotocol/, /@opentelemetry\/api/] } },
};

export default defineConfig({
  resolve: {
    alias: {
      '@': web,
      // One file with every icon: the default entry makes each worker load a file per icon, about 7,000.
      '@tabler/icons-react': path.resolve(web, '../node_modules/@tabler/icons-react/dist/cjs/tabler-icons-react.cjs'),
      'server-only': path.resolve(web, 'test/server-only.ts'),
      'node:test': path.resolve(import.meta.dirname, 'test/node-test.ts'),
    },
    conditions: [sourceCondition, ...defaultClientConditions],
  },
  ssr: {
    resolve: { conditions: [sourceCondition, ...defaultServerConditions] },
  },
  test: {
    maxWorkers: 4,
    // Tests make a lot of short-lived objects; with room for them, collecting takes a third less time.
    execArgv: ['--max-semi-space-size=32'],
    // Files share a worker and the modules it loaded; the setup files undo what a file leaves behind.
    isolate: false,
    coverage: {
      provider: 'v8',
      reporter: ['json-summary', 'lcov', 'text-summary'],
      include: ['apps/web/src/**/*.{ts,tsx}'],
      exclude: ['**/*.d.ts', '**/*.spec.{ts,tsx}', 'apps/web/src/test/**'],
      // A few points under what the web app measures, so that it cannot quietly erode.
      thresholds: { statements: 62, branches: 53, functions: 52, lines: 65 },
    },
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          include: [
            'packages/{agent-protocol,core,engine-adapter,libvirt-adapter,libvirt-rpc,rfb}/src/**/*.spec.ts',
            'packages/libvirt-rpc/scripts/**/*.spec.mts',
            'apps/{display-sidecar,firewall-agent,host-agent,orchestrator,stream-relay}/src/**/*.{spec,test}.ts',
            'apps/display-sidecar/scripts/*.test.mjs',
          ],
          testTimeout: 8_000,
          setupFiles: [sharedModules, noDiskFlush, cleanUp],
          fakeTimers: {
            toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'],
          },
        },
      },
      {
        extends: true,
        test: {
          ...webTest,
          name: 'web-server',
          include: ['apps/web/src/{app,server}/**/*.spec.{ts,tsx}'],
          // Pages load the interface, which the workers of the next project have already. Parentheses in a glob make a
          // group, hence the wildcards.
          exclude: ['apps/web/src/app/*protected*/**'],
          setupFiles: [sharedModules, noDiskFlush, webSetup, cleanUp],
        },
      },
      {
        extends: true,
        test: {
          ...webTest,
          name: 'web',
          include: [
            'apps/web/src/{components,features,hooks,i18n,lib,shared}/**/*.spec.{ts,tsx}',
            'apps/web/src/app/*protected*/**/*.spec.{ts,tsx}',
          ],
          environment: 'jsdom',
          environmentOptions: { jsdom: { url: 'https://localhost:3000/' } },
          setupFiles: [sharedModules, noDiskFlush, webSetup, './apps/web/src/setup-tests.tsx', cleanUp],
        },
      },
    ],
  },
});
