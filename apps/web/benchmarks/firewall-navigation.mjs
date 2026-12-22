// Run from the repository root with Node 26 and the path to a built apps/web.
/* eslint testing-library/prefer-screen-queries: "off" -- Playwright queries the rendered browser page. */
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import Database from 'better-sqlite3'
import { seedBenchmarkDirectory } from './benchmark-directory.mjs'
import { withDeviceBenchmark } from './device-benchmark.mjs'

const firewallPath = '/admin/networking/firewall'
const healthy = { ok: true, status: 'healthy', message: 'Available' }
const services = Object.fromEntries(
  ['orchestrator', 'docker', 'runtime', 'display', 'firewall', 'ocr'].map(key => [key, healthy])
)
const manifest = {
  revision: 1,
  features: [{ key: 'feature.firewall', enabled: true, supported: true, effective: true }]
}
let devices
function respond(url) {
  switch (url.pathname) {
    case '/api/v1/features':
      return JSON.stringify(manifest)
    case '/api/v1/diagnostics/summary':
      return JSON.stringify({ ok: true, docker: true, runtime: true, display: true, services })
    case '/api/v1/devices':
      return devices
    case '/api/v1/platform/containers':
      return '[]'
    default:
      return undefined
  }
}

function observeNavigation(path) {
  let lastLcp
  const observer = new PerformanceObserver(list => {
    lastLcp = list.getEntries().at(-1)?.startTime
  })
  observer.observe({ type: 'largest-contentful-paint', buffered: true })
  window.readLcp = () => observer.takeRecords().at(-1)?.startTime ?? lastLcp
  document.addEventListener(
    'click',
    event => {
      if (event.target.closest('a')?.pathname === path) window.firewallClick = event.timeStamp
    },
    true
  )
}

await withDeviceBenchmark({ respond }, async ({ app, browser, origin, signedIn, databasePath }) => {
  devices = JSON.stringify(
    Array.from({ length: 64 }, (_, i) => ({
      ...app,
      id: '00000000-0000-4000-8000-' + String(i).padStart(12, '0'),
      ownerUserId: 'operator-' + String(i % 40).padStart(5, '0'),
      name: 'Device ' + String(i).padStart(2, '0')
    }))
  )
  const db = new Database(databasePath)
  try {
    for (const [accounts, groups] of [
      [48, 8],
      [2000, 200],
      [20000, 8000]
    ]) {
      seedBenchmarkDirectory(db, accounts, groups)
      const samples = { clickToSelection: [], coldToSelection: [], coldLcp: [], coldDocumentBytes: [] }
      for (let run = 0; run < 6; run++) {
        for (const mode of ['click', 'cold-selection', 'cold-paint']) {
          const context = await browser.newContext({
            baseURL: origin,
            viewport: { width: 1440, height: 900 },
            storageState: signedIn
          })
          try {
            const page = await context.newPage()
            await page.addInitScript(observeNavigation, firewallPath)
            await page.goto(mode === 'click' ? '/admin/system/health' : firewallPath, { waitUntil: 'domcontentloaded' })
            if (mode === 'click') {
              await page.getByRole('link', { name: 'Firewall agent', exact: true }).click()
            }
            const ownerLink = page.getByRole('link', { name: 'Device 00 · operator-00000', exact: true })
            await ownerLink.waitFor()
            if (mode === 'cold-paint') {
              await page.evaluate(() => document.fonts.ready.then(() => undefined))
              await delay(500)
              const [lcp, bytes] = await page.evaluate(() => [
                window.readLcp(),
                performance.getEntriesByType('navigation')[0].decodedBodySize
              ])
              assert.ok(lcp > 0 && bytes > 0)
              if (run) {
                samples.coldLcp.push(lcp)
                samples.coldDocumentBytes.push(bytes)
              }
              continue
            }
            const row = page.getByRole('row').filter({ has: ownerLink })
            await row.getByRole('checkbox', { name: 'Select row' }).press('Space')
            const elapsed = await page.evaluate(async clicked => {
              const start = clicked ? window.firewallClick : 0
              if (!Number.isFinite(start)) throw new Error('Missing navigation click')
              for (;;) {
                await new Promise(resolve => requestAnimationFrame(resolve))
                if (performance.now() - start > 30000) throw new Error('Selection did not become usable')
                const action = [...document.querySelectorAll('button:enabled')].find(
                  el => el.textContent.trim() === 'Sync 1 selected'
                )
                const selected = document.querySelector(
                  'tr[data-state="selected"] a[aria-label="Device 00 · operator-00000"]'
                )
                if (action && selected?.getBoundingClientRect().height > 0) {
                  await new Promise(resolve => requestAnimationFrame(resolve))
                  return performance.now() - start
                }
              }
            }, mode === 'click')
            if (run) samples[mode === 'click' ? 'clickToSelection' : 'coldToSelection'].push(elapsed)
          } finally {
            await context.close()
          }
        }
      }
      const median = Object.fromEntries(
        Object.entries(samples).map(([key, values]) => [key, values.toSorted((a, b) => a - b)[2]])
      )
      process.stdout.write(JSON.stringify({ accounts, groups, devices: 64, median, samples }) + '\n')
    }
  } finally {
    db.close()
  }
})
