import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  // The runners of GitHub are slower than a developer's computer, and now and then a page takes seconds to update.
  timeout: process.env.CI ? 60_000 : 30_000,
  expect: { timeout: process.env.CI ? 15_000 : 5_000 },
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://127.0.0.1:3001',
    trace: 'on-first-retry'
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile-chromium', use: { ...devices['Pixel 7'] } },
    // The console player uses pointer events, ResizeObserver and fullscreen, so Firefox runs its spec too.
    { name: 'firefox', testMatch: 'console-player.spec.ts', use: { ...devices['Desktop Firefox'] } }
  ],
  // Serves a build made with ENABLE_SKELETON_CONTRACT_ROUTE=1, which compiles the fixture route.
  webServer: {
    command: 'pnpm start',
    env: {
      ENABLE_SKELETON_CONTRACT_ROUTE: '1'
    },
    url: 'http://127.0.0.1:3001/login',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000
  }
})
