// Run from the repository root with Node 26 and the path to a built apps/web.
/* eslint testing-library/prefer-screen-queries: "off" -- Playwright queries the rendered browser page. */
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { dockerHosts, withDeviceBenchmark } from './device-benchmark.mjs'

const containerName = i => 'runtime-worker-' + String(i).padStart(6, '0')
const id = i => i.toString(16).padStart(64, '0')
function inventory(count) {
  const rows = Array.from({ length: count }, (_, i) => ({
    id: id(i),
    shortId: id(i).slice(-12),
    names: [containerName(i)],
    image: 'local/android:' + (i % 16),
    imageId: 'image-' + (i % 16),
    state: 'running',
    status: 'Up',
    managed: true,
    orphaned: false,
    applicationId: 'app-' + i,
    component: 'runtime',
    networks: ['device-' + i],
    ports: [],
    labels: {},
    command: 'boot',
    createdAt: '2026-01-01'
  }))
  let seed = 7
  for (let i = rows.length - 1; i > 0; i--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const j = seed % (i + 1)
    ;[rows[i], rows[j]] = [rows[j], rows[i]]
  }
  return {
    containers: JSON.stringify(rows),
    summaries: JSON.stringify(rows.map(row => ({ id: row.applicationId, name: row.names[0] })))
  }
}

function observe() {
  let lcp
  const observer = new PerformanceObserver(list => {
    lcp = list.getEntries().at(-1)?.startTime
  })
  observer.observe({ type: 'largest-contentful-paint', buffered: true })
  window.readLcp = () => observer.takeRecords().at(-1)?.startTime ?? lcp
  document.addEventListener(
    'keydown',
    event => {
      if (event.key === 'Enter' && event.target.type === 'search') window.searchStart = event.timeStamp
    },
    true
  )
}

let fixture
let inventoryReads = 0
function respond(url) {
  if (url.pathname === '/api/v1/platform/docker/hosts') return dockerHosts
  if (url.pathname === '/api/v1/platform/docker/hosts/local/containers') {
    inventoryReads++
    return fixture?.containers ?? '[]'
  }
  if (url.pathname === '/api/v1/devices/summaries') return fixture?.summaries ?? '[]'
}

await withDeviceBenchmark({ respond }, async ({ browser, origin, signedIn }) => {
  for (const count of [48, 2000, 10000]) {
    fixture = inventory(count)
    const samples = { searchToSelection: [], coldToSelection: [], coldLcp: [] }
    for (let run = 0; run < 6; run++) {
      for (const mode of ['search', 'cold']) {
        const context = await browser.newContext({
          baseURL: origin,
          storageState: signedIn,
          viewport: { width: 1440, height: 900 }
        })
        try {
          const page = await context.newPage()
          await page.addInitScript(observe)
          const target = count - 1
          const initial = mode === 'cold' ? target : 0
          await page.goto('/admin/docker/containers?q=' + containerName(initial), { waitUntil: 'domcontentloaded' })
          const path = '/admin/docker/containers/local/' + id(target)
          if (mode === 'search') {
            await page
              .locator('a[href="/admin/docker/containers/local/' + id(initial) + '"]')
              .first()
              .waitFor()
            await page.evaluate(() => document.fonts.ready.then(() => undefined))
            await delay(500)
            const lcp = await page.evaluate(() => window.readLcp())
            assert.ok(lcp > 0)
            if (run) samples.coldLcp.push(lcp)
            const search = page.getByPlaceholder('Search containers')
            await search.fill(containerName(target))
            const reads = inventoryReads
            await search.press('Enter')
            await page.waitForFunction(href => document.querySelector('tr a[href="' + href + '"]'), path)
            assert.ok(inventoryReads > reads, 'Search must request a fresh inventory')
          }
          const row = page.getByRole('row').filter({ has: page.locator('a[href="' + path + '"]') })
          await row.getByRole('checkbox', { name: 'Select row' }).press('Space')
          await page.waitForFunction(
            href => document.querySelector('tr[data-state="selected"] a[href="' + href + '"]'),
            path
          )
          const elapsed = await page.evaluate(async searched => {
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
            return performance.now() - (searched ? window.searchStart : 0)
          }, mode === 'search')
          assert.ok(elapsed > 0)
          if (run) samples[mode === 'search' ? 'searchToSelection' : 'coldToSelection'].push(elapsed)
        } finally {
          await context.close()
        }
      }
    }
    const median = Object.fromEntries(
      Object.entries(samples).map(([key, values]) => [key, values.toSorted((a, b) => a - b)[2]])
    )
    process.stdout.write(JSON.stringify({ count, median, samples }) + '\n')
  }
})
