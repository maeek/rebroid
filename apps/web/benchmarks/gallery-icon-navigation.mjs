// Run from the repository root with Node 26 and the path to a built apps/web.
/* eslint testing-library/prefer-screen-queries: "off" -- Playwright queries the rendered browser page. */
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { dockerHosts, withDeviceBenchmark } from './device-benchmark.mjs'

const deviceId = index => '00000000-0000-4000-8000-' + String(index).padStart(12, '0')
const first = deviceId(0)
let gallery = '[]'
let example
const healthy = { ok: true, status: 'healthy', message: 'Available' }
const services = Object.fromEntries(
  ['orchestrator', 'docker', 'runtime', 'display', 'firewall', 'ocr'].map(key => [key, healthy])
)
function respond(url) {
  if (url.pathname === '/api/v1/diagnostics/summary')
    return JSON.stringify({ ok: true, docker: true, runtime: true, display: true, services })
  if (url.pathname === '/api/v1/devices/gallery') return gallery
  if (url.pathname === '/api/v1/platform/docker/hosts') return dockerHosts
  if (url.pathname === '/api/v1/platform/docker/hosts/local/images') return '[]'
  if (url.pathname.startsWith('/api/v1/devices/' + deviceId(0).slice(0, -12))) {
    return JSON.stringify({ ...example, id: url.pathname.split('/').at(-1) })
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
    'click',
    event => {
      if (event.target.closest('a')?.pathname === '/machines') window.galleryClick = event.timeStamp
    },
    true
  )
}

await withDeviceBenchmark({ respond }, async ({ app, browser, origin, signedIn, databasePath }) => {
  example = app
  const root = join(dirname(databasePath), 'icons')
  const icon = await readFile(new URL('../public/rebroid-icon-192.png', import.meta.url))
  for (const [devices, customIcons] of [
    [48, 0],
    [2000, 0],
    [10000, 0],
    [10000, 100]
  ]) {
    gallery = JSON.stringify(
      Array.from({ length: devices }, (_, i) => ({
        id: deviceId(i),
        name: 'Worker ' + i,
        ownerUserId: 'admin',
        kind: app.kind,
        operations: app.operations,
        status: 'stopped',
        lifecycleStage: 'stopped',
        containerImage: 'local/android:14',
        apkPackageName: null,
        updatedAt: '2026-01-01T00:00:00Z'
      }))
    )
    if (customIcons) {
      await mkdir(root, { recursive: true })
      for (let i = 0; i < customIcons; i++) {
        const id = deviceId(i * (devices / customIcons))
        const revision = 'a'.repeat(32)
        const fileName = id + '.' + revision + '.png'
        await writeFile(join(root, fileName), icon)
        await writeFile(
          join(root, id + '.json'),
          JSON.stringify({
            icon: '/api/device-icons/' + id + '?v=' + revision,
            fileName,
            mimeType: 'image/png',
            revision
          })
        )
      }
    }
    const samples = { clickToSelection: [], coldToSelection: [], coldLcp: [] }
    for (let run = 0; run < 6; run++) {
      for (const mode of ['click', 'cold', 'lcp']) {
        const context = await browser.newContext({
          baseURL: origin,
          storageState: signedIn,
          viewport: { width: 1440, height: 900 }
        })
        try {
          const page = await context.newPage()
          if (process.env.BENCH_DEBUG) page.on('pageerror', error => process.stderr.write(error.message + '\n'))
          await page.addInitScript(observe)
          await page.goto(mode === 'click' ? '/machines/new/android' : '/machines', { waitUntil: 'domcontentloaded' })
          if (mode === 'click') {
            await page.getByRole('textbox', { name: /^Name/ }).waitFor()
            await page.locator('main a[href="/machines"]:visible').first().click()
          }
          await page.waitForFunction(id => document.querySelector('[data-app-tile="' + id + '"]'), first)
          if (customIcons)
            await page.waitForFunction(
              id => document.querySelector('[data-app-tile="' + id + '"] img')?.naturalWidth > 0,
              first
            )
          if (mode === 'lcp') {
            await page.evaluate(() => document.fonts.ready.then(() => undefined))
            await delay(500)
            const elapsed = await page.evaluate(() => window.readLcp())
            assert.ok(elapsed > 0)
            if (run) samples.coldLcp.push(elapsed)
            continue
          }
          await page.getByRole('button', { name: 'Select apps', exact: true }).press('Space')
          const selection = page.getByRole('button', { name: 'Select Worker 0', exact: true })
          await selection.press('Space')
          assert.equal(await selection.getAttribute('aria-pressed'), 'true')
          const elapsed = await page.evaluate(async clicked => {
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
            return performance.now() - (clicked ? window.galleryClick : 0)
          }, mode === 'click')
          assert.ok(elapsed > 0)
          if (run) samples[mode === 'click' ? 'clickToSelection' : 'coldToSelection'].push(elapsed)
        } finally {
          await context.close()
        }
      }
    }
    const median = Object.fromEntries(
      Object.entries(samples).map(([key, values]) => [key, values.toSorted((a, b) => a - b)[2]])
    )
    process.stdout.write(JSON.stringify({ devices, customIcons, median, samples }) + '\n')
  }
})
