import { describe, test } from 'vitest'
import { getDatabase, resetDatabaseForTests } from '@/server/persistence/database'
import { listShortcuts } from '@/server/persistence/workflow-shortcuts-repository'

process.env.WEB_DATABASE_PATH = ':memory:'

for (const count of [4, 100, 1_000]) {
  describe(`${count} app shortcuts and ${count} device shortcuts`, () => {
    function setup() {
      resetDatabaseForTests()
      const db = getDatabase()
      db.exec(`INSERT INTO users (id, username, name, disabled, password_change_required, session_version,
        accent_color, password_hash, mfa_recovery_codes_json, created_at, updated_at)
        VALUES ('owner', 'owner', 'Operator', 0, 0, 1, 'blue', '', '[]', '', '')`)
      const insert = db.prepare(`INSERT INTO workflow_shortcuts
        (id, user_id, settings, target_name, workflow_name, created_at, updated_at)
        VALUES (?, 'owner', ?, 'Selgros', 'Show shop card', '2026', '2026')`)
      db.transaction(() => {
        for (let i = 0; i < count; i++) {
          for (const kind of ['managed', 'external']) {
            const target = {
              kind,
              targetDeviceId: 'target',
              ...(kind === 'managed' && { startPolicy: 'start-if-needed', profile: { binding: 'current' } })
            }
            insert.run(
              kind + i,
              JSON.stringify({ name: 'Show shop card', automationId: 'workflow', presentation: 'stay-here', target })
            )
          }
        }
      })()
    }

    test('load all matching rows', async ({ bench }) => {
      setup()
      await bench('load all matching rows', () => {
        if (listShortcuts('owner', 'managed').length !== count) throw new Error('Unexpected count')
      }).run()
    })
    test('load mobile preview and expansion indicator', async ({ bench }) => {
      setup()
      await bench('load mobile preview and expansion indicator', () => {
        if (listShortcuts('owner', 'managed', 3).length !== 3) throw new Error('Unexpected count')
      }).run()
    })
  })
}
