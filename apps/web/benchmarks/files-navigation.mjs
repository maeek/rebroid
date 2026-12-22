// Pass the apps/web directory of a production build. Uses a disposable DB and a loopback orchestrator fixture.
/* eslint testing-library/prefer-screen-queries: "off" -- Playwright queries the actual browser page. */
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { withDeviceBenchmark } from './device-benchmark.mjs'

const downloads = '/data/media/0/Download'
const storage = '/data/media/0'
const makeListing = (path, count, modifiedAt) => {
  const data = Array.from({ length: count }, (_, n) => {
    const name = 'capture-' + (n + 1) + '.png'
    return { name, path: path + '/' + name, type: 'file', sizeBytes: 2048, itemCount: null, modifiedAt }
  })
  // RuntimeDataFilesService returns the files in lexicographic locale order.
  return JSON.stringify(data.sort((a, b) => a.name.localeCompare(b.name)))
}
const listings = new Map()
const requests = new Map()
await withDeviceBenchmark(
  {
    respond(url, device) {
      if (url.pathname !== device + '/runtime/data-files') return undefined
      const path = url.searchParams.get('path')
      requests.set(path, (requests.get(path) ?? 0) + 1)
      return listings.get(path) ?? '[]'
    }
  },
  async ({ app, browser, origin, signedIn }) => {
    for (const count of [100, 2000, 12000]) {
      for (const path of [downloads, storage]) listings.set(path, makeListing(path, count, app.updatedAt))
      const timings = { overview: [], filesPage: [], internalStorage: [] }
      const overviewJs = []
      for (let run = 0; run < 8; run++) {
        const session = await browser.newContext({
          baseURL: origin,
          viewport: { width: 1440, height: 900 },
          storageState: signedIn
        })
        const page = await session.newPage()
        await page.addInitScript(() => {
          window.overviewReady = new Promise((resolve, reject) => {
            const timeout = setTimeout(() => reject(new Error('Overview navigation did not hydrate')), 15000)
            const observer = new MutationObserver(() => {
              if (
                !document.querySelector(
                  'nav[aria-label="App sections"][data-indicator-ready] a[data-resource-item="files"]'
                )
              )
                return
              clearTimeout(timeout)
              observer.disconnect()
              requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now())))
            })
            observer.observe(document, {
              subtree: true,
              childList: true,
              attributes: true,
              attributeFilter: ['data-indicator-ready']
            })
          })
        })
        await page.goto('/machines/android/' + app.id)
        const overview = await page.evaluate(() => window.overviewReady)
        // Let ordinary viewport prefetch run before the user chooses the tab.
        await delay(250)
        if (run > 0) {
          timings.overview.push(overview)
          overviewJs.push(
            await page.evaluate(() =>
              performance
                .getEntriesByType('resource')
                .filter(r => new URL(r.name).pathname.endsWith('.js'))
                .reduce((n, r) => n + r.encodedBodySize, 0)
            )
          )
        }
        for (const [operation, path, control] of [
          [
            'filesPage',
            downloads,
            page.getByRole('navigation', { name: 'App sections' }).getByRole('link', { name: 'Files', exact: true })
          ],
          [
            'internalStorage',
            storage,
            page.getByRole('navigation', { name: 'File locations' }).getByRole('button', { name: 'Internal storage' })
          ]
        ]) {
          await control.waitFor()
          const previous = requests.get(path) ?? 0
          await page.evaluate(() =>
            document.addEventListener('click', () => performance.mark('files-click'), { once: true, capture: true })
          )
          await control.click()
          const elapsed = await page.evaluate(
            async ({ path: folder, count: entries }) => {
              const start = performance.getEntriesByName('files-click').at(-1).startTime
              for (;;) {
                await new Promise(resolve => requestAnimationFrame(resolve))
                if (performance.now() - start > 15000) throw new Error('Timed out waiting for the folder ' + folder)
                const rows = [...document.querySelectorAll('button[data-runtime-file-entry]')]
                const status = [...document.querySelectorAll('[role=status]')].some(
                  el => el.textContent === entries + ' entries in ' + folder + '.'
                )
                if (
                  status &&
                  rows.length === 20 &&
                  rows.every(
                    (row, i) =>
                      row.dataset.runtimeFileEntry === folder + '/capture-' + (i + 1) + '.png' &&
                      !row.disabled &&
                      row.getBoundingClientRect().height > 0
                  )
                ) {
                  await new Promise(resolve => requestAnimationFrame(resolve))
                  return performance.now() - start
                }
              }
            },
            { path, count }
          )
          assert.equal(requests.get(path), previous + 1)
          if (run > 0) timings[operation].push(elapsed)
        }
        await session.close()
      }
      process.stdout.write(
        JSON.stringify({ count, medianOverviewJsBytes: overviewJs.toSorted((a, b) => a - b)[3] }) + '\n'
      )
      for (const [operation, samples] of Object.entries(timings)) {
        process.stdout.write(
          JSON.stringify({ count, operation, medianMs: samples.toSorted((a, b) => a - b)[3], samples }) + '\n'
        )
      }
    }
  }
)
