// Run from the repository root with Node 26 and a built apps/web directory as the first argument.
// Add --cold-select to measure a fresh visit through the first keyboard selection.
/* eslint testing-library/prefer-screen-queries: "off" -- These are Playwright browser locators. */
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import Database from 'better-sqlite3'
import { seedBenchmarkDirectory } from './benchmark-directory.mjs'
import { withDeviceBenchmark } from './device-benchmark.mjs'

function expectedFirstRows(db) {
  // The other two memberships are determined by the first. Ties use user ID, including on descending sorts.
  return db
    .prepare(
      `SELECT u.id FROM users u JOIN group_memberships m ON m.user_id=u.id AND m.position=0
    JOIN groups g ON g.id=m.group_id ORDER BY g.name, u.id LIMIT 3`
    )
    .pluck()
    .all()
}

function observeSort(expected) {
  let lastLcp
  const observer = new PerformanceObserver(list => {
    lastLcp = list.getEntries().at(-1)?.startTime
  })
  observer.observe({ type: 'largest-contentful-paint', buffered: true })
  window.readLcp = () => observer.takeRecords().at(-1)?.startTime ?? lastLcp
  document.addEventListener(
    'click',
    event => {
      const header = event.target.closest('th')
      if (header?.querySelector('button')?.textContent.trim() !== 'Groups') return
      window.sorted = new Promise((resolve, reject) => {
        const frame = () => {
          if (performance.now() - event.timeStamp > 60000) return reject(new Error('Sorted rows did not become usable'))
          const rows = [...document.querySelectorAll('tr[data-row-actions-scope]')].slice(0, expected.length)
          if (
            header.getAttribute('aria-sort') === 'ascending' &&
            rows.length === expected.length &&
            rows.every(
              (row, i) =>
                row.querySelector('a')?.getAttribute('href') === '/admin/security/users/' + expected[i] &&
                row.getBoundingClientRect().height > 0 &&
                row.querySelector('[role="checkbox"][aria-label="Select row"]:not([aria-disabled="true"])')
            )
          ) {
            requestAnimationFrame(() => resolve(performance.now() - event.timeStamp))
          } else requestAnimationFrame(frame)
        }
        requestAnimationFrame(frame)
      })
    },
    true
  )
}

async function selectUser(page, userId) {
  const row = page.getByRole('row').filter({ has: page.locator('a[href="/admin/security/users/' + userId + '"]') })
  await row.getByRole('checkbox', { name: 'Select row' }).press('Space')
  return page.evaluate(
    id =>
      new Promise((resolve, reject) => {
        const frame = () => {
          if (performance.now() > 90000) return reject(new Error('Selected row did not paint'))
          if (
            document.querySelector('a[href="/admin/security/users/' + id + '"]')?.closest('tr')?.dataset.state ===
            'selected'
          ) {
            requestAnimationFrame(() => resolve(performance.now()))
          } else requestAnimationFrame(frame)
        }
        requestAnimationFrame(frame)
      }),
    userId
  )
}

const coldSelection = process.argv.includes('--cold-select')
await withDeviceBenchmark({}, async ({ browser, origin, signedIn, databasePath }) => {
  const db = new Database(databasePath)
  try {
    for (const [users, groups] of [
      [48, 8],
      [2000, 200],
      [20000, 8000]
    ]) {
      seedBenchmarkDirectory(db, users, groups)
      const expected = expectedFirstRows(db)
      const samples = coldSelection ? { coldToSelection: [] } : { clickToSortedRows: [], coldLcp: [] }
      for (let run = 0; run < 6; run++) {
        const session = await browser.newContext({
          baseURL: origin,
          viewport: { width: 1440, height: 900 },
          storageState: signedIn
        })
        try {
          const page = await session.newPage()
          await page.addInitScript(observeSort, expected)
          await page.goto('/admin/security/users', { waitUntil: 'domcontentloaded', timeout: 90000 })
          if (coldSelection) {
            const elapsed = await selectUser(page, 'operator-00000')
            if (run > 0) samples.coldToSelection.push(elapsed)
            continue
          }
          const header = page.getByRole('columnheader').getByRole('button', { name: 'Groups', exact: true })
          await header.waitFor()
          await page
            .getByRole('link', { name: /Operator 00000/ })
            .first()
            .waitFor()
          await page.evaluate(() => document.fonts.ready.then(() => undefined))
          await delay(500)
          const lcp = await page.evaluate(() => window.readLcp())
          assert.ok(lcp > 0)
          await header.click({ timeout: 90000 })
          const elapsed = await page.evaluate(() => window.sorted)
          assert.ok(elapsed > 0)
          await selectUser(page, expected[1])
          if (run > 0) {
            samples.clickToSortedRows.push(elapsed)
            samples.coldLcp.push(lcp)
          }
        } finally {
          await session.close()
        }
      }
      const median = Object.fromEntries(
        Object.entries(samples).map(([key, values]) => [key, values.toSorted((a, b) => a - b)[2]])
      )
      process.stdout.write(JSON.stringify({ users, groups, median, samples }) + '\n')
    }
  } finally {
    db.close()
  }
})
