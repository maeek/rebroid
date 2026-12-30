// Run from the repository root against a production apps/web build.
/* eslint testing-library/prefer-screen-queries: "off" -- Playwright queries the browser page. */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import Database from 'better-sqlite3'
import { seedBenchmarkDirectory } from './benchmark-directory.mjs'
import { withDeviceBenchmark } from './device-benchmark.mjs'

await withDeviceBenchmark({}, async ({ browser, origin, signedIn, databasePath }) => {
  const db = new Database(databasePath)
  try {
    const icon = await readFile(new URL('../public/rebroid-icon-192.png', import.meta.url))
    for (const [users, groups, includePhotos] of [
      [48, 8, false],
      [20000, 8000, false],
      [20000, 8000, true]
    ]) {
      seedBenchmarkDirectory(db, users, groups)
      const photos = includePhotos
        ? db
            .prepare("UPDATE users SET avatar_data_url = ? WHERE id LIKE 'operator-%' AND rowid % 2 = 0")
            .run('data:image/png;base64,' + icon.toString('base64')).changes
        : 0
      const target = 'team-00007'
      db.prepare('UPDATE groups SET permissions_json = ? WHERE id = ?').run(
        JSON.stringify({ 'applications:start': false }),
        target
      )
      const samples = []
      for (let run = 0; run < 8; run++) {
        const context = await browser.newContext({ baseURL: origin, storageState: signedIn })
        try {
          const page = await context.newPage()
          await page.goto('/admin/security/groups/' + target, { waitUntil: 'commit' })
          await page.getByRole('heading', { name: 'Team 00007', exact: true }).waitFor()
          await page.getByRole('tab', { name: 'Permissions' }).click()
          const setting = page.getByRole('region', { name: 'Android devices' })
          await setting.getByText('1 denied').waitFor()
          assert.equal(await setting.getByRole('radio', { checked: true }).count(), 0)
          const elapsed = await setting.evaluate(
            () =>
              new Promise(resolve =>
                requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now())))
              )
          )
          if (run > 0) samples.push(Math.round(elapsed))
        } finally {
          await context.close()
        }
      }
      process.stdout.write(
        JSON.stringify({ users, groups, photos, medianMs: samples.toSorted((a, b) => a - b)[3], samples }) + '\n'
      )
    }
  } finally {
    db.close()
  }
})
