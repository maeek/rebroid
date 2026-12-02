import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, test } from 'vitest'
import { startAccountSession } from '@/server/auth/account-sessions'
import { authOptions } from '@/server/auth/auth'
import { getUserById } from '@/server/auth/user-queries'
import { getDatabase, resetDatabaseForTests } from '@/server/persistence/database'
import type { AccountSessionIdentity } from '@/server/auth/session-identity'

const directory = mkdtempSync(join(tmpdir(), 'rebroid-account-bench-'))
let fixture = 0

afterAll(() => {
  resetDatabaseForTests()
  rmSync(directory, { recursive: true, force: true })
})

for (const count of [1, 100, 1_000]) {
  describe(`${count} accounts`, () => {
    let token: AccountSessionIdentity
    const setup = () => {
      resetDatabaseForTests()
      process.env.WEB_DATABASE_PATH = join(directory, `${fixture++}.sqlite`)
      const db = getDatabase()
      db.exec(`INSERT INTO groups VALUES ('users', 'Users', '', '{}', '{}', '', '')`)
      const user = db.prepare(`INSERT INTO users
        (id, username, name, disabled, password_change_required, session_version,
         accent_color, password_hash, mfa_recovery_codes_json, created_at, updated_at)
        VALUES (?, ?, 'Operator', 0, 0, 1, 'blue', '', '[]', '', '')`)
      const membership = db.prepare("INSERT INTO group_memberships VALUES (?, 'users', 0)")
      db.transaction(() => {
        for (let i = 0; i < count; i++) {
          user.run(String(i), 'operator-' + i)
          membership.run(String(i))
        }
      })()
      token = startAccountSession({ id: String(count - 1), sessionVersion: 1 }, 'fixture')!
    }

    let index = 0
    test('resolve account with permissions', async ({ bench }) => {
      setup()
      await bench('resolve account with permissions', async () => {
        const id = String(index++ % count)
        const account = await getUserById(id)
        if (account?.id !== id || account.groupIds[0] !== 'users') throw new Error('Unexpected account')
      }).run({ time: 350, iterations: 15 })
    })
    test('missing account', async ({ bench }) => {
      setup()
      await bench('missing account', async () => {
        if ((await getUserById('absent')) !== null) throw new Error('Unexpected account')
      }).run({ time: 350, iterations: 15 })
    })
    test('resolve active session', async ({ bench }) => {
      setup()
      await bench('resolve active session', async () => {
        const session = await authOptions.callbacks!.session!({
          session: { expires: '', user: { id: token.userId } },
          token,
          user: { id: token.userId, email: 'operator@example.invalid', emailVerified: null },
          trigger: 'update',
          newSession: undefined
        })
        if (!session.user || !('id' in session.user) || session.user.id !== token.userId) {
          throw new Error('Unexpected session')
        }
      }).run({ time: 350, iterations: 15 })
    })
  })
}
