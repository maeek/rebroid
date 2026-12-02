import { describe, test } from 'vitest'
import { listAuditEvents } from '@/server/persistence/audit-repository'
import { getDatabase, resetDatabaseForTests } from '@/server/persistence/database'

process.env.WEB_DATABASE_PATH = ':memory:'

for (const size of [1_000, 100_000, 500_000]) {
  describe(`${size.toLocaleString('en-US')} audit events across 1,000 devices`, () => {
    const setup = () => {
      resetDatabaseForTests()
      const db = getDatabase()
      const insert = db.prepare(`
        INSERT INTO audit_events (created_at, actor_user_id, actor_label, action, category,
                                  resource_type, resource_id, resource_label, outcome, details_json)
        VALUES (?, ?, 'Operator', 'application.start', 'application', 'device', ?, 'Phone', ?, ?)
      `)
      const details = JSON.stringify({ note: 'x'.repeat(160) })
      db.transaction(() => {
        for (let i = 0; i < size; i++) {
          insert.run(
            new Date(1_700_000_000_000 + Math.floor(i / 5) * 1_000).toISOString(),
            `user-${i % 50}`,
            `device-${i % 1_000}`,
            i % 9 === 0 ? 'failure' : 'success',
            details
          )
        }
      })()
      db.exec('ANALYZE')
    }

    test('one device', async ({ bench }) => {
      setup()
      await bench('one device', () => {
        const { total } = listAuditEvents({ resourceType: 'device', resourceId: 'device-23' })
        if (total !== size / 1_000) throw new Error('Unexpected device event count')
      }).run()
    })

    test('all devices', async ({ bench }) => {
      setup()
      await bench('all devices', () => {
        if (listAuditEvents().total !== size) throw new Error('Unexpected audit event count')
      }).run()
    })
  })
}
