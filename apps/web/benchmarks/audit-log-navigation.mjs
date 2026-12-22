// Build apps/web and run this file from the repository root. Only the disposable benchmark database is modified.
/* eslint testing-library/prefer-screen-queries: "off" -- Playwright queries the rendered page. */
import assert from 'node:assert/strict'
import Database from 'better-sqlite3'
import { withDeviceBenchmark } from './device-benchmark.mjs'

const rareAction = 'automation.trigger.update'
const interval = 5000

async function inspectNewestMatch(browser, origin, signedIn, expected) {
  const context = await browser.newContext({
    baseURL: origin,
    storageState: signedIn,
    viewport: { width: 1440, height: 900 }
  })
  try {
    const page = await context.newPage()
    await page.goto('/admin/security/audit-log?action=' + rareAction, { waitUntil: 'commit' })
    const rows = page.getByRole('row', { name: /^Inspect Update trigger by / })
    await rows.first().waitFor()
    assert.equal(await rows.count(), expected / interval + 1)
    await rows.first().press('Enter')
    const dialog = page.getByRole('dialog', { name: 'Update trigger', exact: true })
    await dialog
      .getByRole('region', { name: 'Event data JSON' })
      .getByText('audit-fixture-' + expected, { exact: false })
      .first()
      .waitFor()
    const elapsed = await page.evaluate(async () => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      return performance.now()
    })
    return elapsed
  } finally {
    await context.close()
  }
}

await withDeviceBenchmark({}, async ({ browser, origin, signedIn, databasePath }) => {
  const db = new Database(databasePath)
  try {
    const insert = db.prepare(`INSERT INTO audit_events
      (created_at, actor_user_id, actor_label, action, category, resource_type, resource_id, outcome, details_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    const indexes = db
      .prepare(
        "SELECT name, sql FROM sqlite_schema WHERE type = 'index' AND name IN ('audit_events_action_created_at', 'audit_events_resource_type')"
      )
      .all()
    assert.equal(indexes.length, 2, 'Build the web app with the audit indexes before comparing access paths')
    let seeded = 0
    for (const count of [100, 100000]) {
      db.transaction(() => {
        for (; seeded < count; seeded++) {
          const rare = seeded % interval === 0
          const actor = 'operator-' + (seeded % 40)
          insert.run(
            new Date(Date.UTC(2026, 0, 1) + seeded * 1000).toISOString(),
            actor,
            actor,
            rare ? rareAction : 'application.start',
            rare ? 'automation' : 'application',
            rare ? 'trigger' : 'application',
            'resource-' + seeded,
            seeded % 17 ? 'success' : 'failure',
            JSON.stringify({ reference: 'audit-fixture-' + seeded, description: 'x'.repeat(1024) })
          )
        }
      })()
      db.pragma('wal_checkpoint(TRUNCATE)')
      const expected = Math.floor((count - 1) / interval) * interval
      const samples = { baseline: [], indexed: [] }
      const bytes = {}
      // Alternate the access paths on the same disposable database and production build.
      // Warm each block once after changing the schema before recording five fresh browser visits.
      for (const variant of ['baseline', 'indexed', 'indexed', 'baseline']) {
        for (const index of indexes) {
          if (variant === 'baseline') db.exec('DROP INDEX IF EXISTS ' + index.name)
          else if (!db.prepare('SELECT 1 FROM sqlite_schema WHERE name = ?').get(index.name)) db.exec(index.sql)
        }
        bytes[variant] =
          (db.pragma('page_count', { simple: true }) - db.pragma('freelist_count', { simple: true })) *
          db.pragma('page_size', { simple: true })
        for (let run = 0; run <= 5; run++) {
          const elapsed = await inspectNewestMatch(browser, origin, signedIn, expected)
          if (run > 0) samples[variant].push(elapsed)
        }
      }
      for (const [variant, times] of Object.entries(samples)) {
        const sorted = times.toSorted((a, b) => a - b)
        process.stdout.write(
          JSON.stringify({
            count,
            variant,
            medianMs: (sorted[4] + sorted[5]) / 2,
            databaseBytes: bytes[variant],
            samples: times
          }) + '\n'
        )
      }
    }
  } finally {
    db.close()
  }
})
