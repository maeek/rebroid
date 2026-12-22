// Run from the root with node apps/web/benchmarks/device-configuration-navigation.mjs <built apps/web>.
/* eslint testing-library/prefer-screen-queries: "off" -- These are Playwright browser locators. */
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import Database from 'better-sqlite3'
import { withDeviceBenchmark } from './device-benchmark.mjs'

function growDirectory(db, accounts, groups) {
  const group = db.prepare("INSERT OR IGNORE INTO groups VALUES (?, ?, '', '{}', '{}', '', '')")
  const user = db.prepare(`INSERT OR IGNORE INTO users (id, username, name, disabled, password_change_required,
    session_version, accent_color, password_hash, mfa_recovery_codes_json, created_at, updated_at)
    VALUES (?, ?, ?, 0, 0, 1, 'blue', '', '[]', '', '')`)
  const membership = db.prepare('INSERT OR IGNORE INTO group_memberships VALUES (?, ?, 0)')
  db.transaction(() => {
    for (let i = 0; i < groups; i++) group.run('team-' + i, 'Team ' + i)
    for (let i = 0; i < accounts; i++) {
      const id = 'operator-' + i
      if (user.run(id, id, 'Operator ' + i).changes) membership.run(id, 'team-' + (i % groups))
    }
  })()
}

// Sample readiness inside the browser so Playwright polling is outside the measurement.
function observeNavigation() {
  const observe = check =>
    new Promise((resolve, reject) => {
      const deadline = performance.now() + 30000
      const frame = () => {
        if (performance.now() > deadline) return reject(new Error('Page did not become usable'))
        if (check()) requestAnimationFrame(() => resolve(performance.now()))
        else requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
    })
  let latestPaint = 0
  const lcp = new PerformanceObserver(list => {
    latestPaint = list.getEntries().at(-1).startTime
  })
  lcp.observe({ type: 'largest-contentful-paint', buffered: true })
  window.readLcp = () => lcp.takeRecords().at(-1)?.startTime ?? latestPaint
  const active = id =>
    document.querySelector(
      'nav[aria-label="App sections"][data-indicator-ready] a[data-resource-item="' + id + '"][aria-current="page"]'
    )
  const ready = view =>
    active(view) &&
    (view === 'overview' || document.querySelector('button[aria-label="More configuration actions"]:enabled'))
  const coldView = location.pathname.endsWith('/configuration') ? 'configuration' : 'overview'
  window.menuPaint = () =>
    observe(() => {
      const item = [...document.querySelectorAll('[role="menuitem"]')].find(el => el.textContent.trim() === 'Profiles')
      return item && item.getBoundingClientRect().height > 0
    })
  window.coldReady = observe(() => ready(coldView))
  document.addEventListener(
    'click',
    event => {
      if (!event.target.closest('a[data-resource-item="configuration"]')) return
      window.configClick = performance.now()
      window.configReady = observe(() => ready('configuration'))
    },
    true
  )
}

await withDeviceBenchmark(
  { appOverrides: { ownerUserId: 'operator-0' } },
  async ({ app, browser, origin, signedIn, databasePath }) => {
    const db = new Database(databasePath)
    try {
      for (const [accounts, groups] of [
        [20, 3],
        [1000, 50],
        [10000, 2000]
      ]) {
        growDirectory(db, accounts, groups)
        const samples = {
          overviewLcp: [],
          overviewReady: [],
          clickToMenu: [],
          configurationLcp: [],
          configurationToMenu: []
        }
        for (let run = 0; run < 8; run++) {
          for (const mode of ['navigate', 'cold-paint', 'cold-interaction']) {
            const direct = mode !== 'navigate'
            const session = await browser.newContext({
              baseURL: origin,
              viewport: { width: 1440, height: 900 },
              storageState: signedIn
            })
            try {
              const page = await session.newPage()
              await page.addInitScript(observeNavigation)
              await page.goto('/machines/android/' + app.id + (direct ? '/configuration' : ''), {
                waitUntil: 'domcontentloaded'
              })
              const ready = await page.evaluate(() => window.coldReady)
              // Observe document LCP before first input. Use a separate cold visit for interaction timing.
              if (mode !== 'cold-interaction') {
                await page.evaluate(() => document.fonts.ready.then(() => undefined))
                await delay(500)
                const lcp = await page.evaluate(() => window.readLcp())
                assert.ok(lcp > 0)
                if (run > 0) samples[direct ? 'configurationLcp' : 'overviewLcp'].push(lcp)
                if (direct) continue
                if (run > 0) samples.overviewReady.push(ready)
                await page
                  .getByRole('navigation', { name: 'App sections' })
                  .getByRole('link', { name: 'Configuration', exact: true })
                  .click()
                await page.evaluate(() => window.configReady)
              }
              await page.getByRole('button', { name: 'More configuration actions' }).press('ArrowDown')
              const elapsed = await page.evaluate(async () => (await window.menuPaint()) - (window.configClick ?? 0))
              await page.getByText('Owner: Operator 0', { exact: true }).waitFor()
              assert.equal(await page.getByRole('textbox', { name: /^Name\b/ }).inputValue(), app.name)
              if (run > 0) samples[direct ? 'configurationToMenu' : 'clickToMenu'].push(elapsed)
            } finally {
              await session.close()
            }
          }
        }
        const median = Object.fromEntries(
          Object.entries(samples).map(([name, values]) => [name, values.toSorted((a, b) => a - b)[3]])
        )
        process.stdout.write(JSON.stringify({ accounts, groups, median, samples }) + '\n')
      }
    } finally {
      db.close()
    }
  }
)
