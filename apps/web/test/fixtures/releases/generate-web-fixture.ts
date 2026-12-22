// Writes `<label>/web.sqlite`: a web database from this release's schema with representative rows.
// Run it from the repository root at the commit you tag as a release, for example:
//   node apps/web/test/fixtures/releases/generate-web-fixture.ts v0.8.0
// Committed fixtures are never regenerated; the migration tests upgrade each one to the current schema.
// Every value is a test value. The password of every account is `fixture-password` and MFA secrets are
// encrypted with MFA_ENCRYPTION_KEY=`rebroid-release-fixture-mfa-encryption-key`.
import { createCipheriv, createHash } from 'node:crypto'
import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import argon2 from 'argon2'
import { migrateWebDatabase } from '../../../src/server/persistence/migrations/web-migrations.ts'

const label = process.argv[2]
if (!label || !/^v\d+\.\d+\.\d+$/.test(label)) {
  process.stderr.write('Usage: node generate-web-fixture.ts <release label, for example v0.8.0>\n')
  process.exit(1)
}
const target = join(dirname(fileURLToPath(import.meta.url)), label, 'web.sqlite')
if (existsSync(target)) {
  process.stderr.write(`${target} already exists. Committed fixtures are never regenerated.\n`)
  process.exit(1)
}

const mfaKey = createHash('sha256').update('rebroid-release-fixture-mfa-encryption-key').digest()
const encryptMfaSecret = (secret: string, ivSeed: string) => {
  const iv = createHash('sha256').update(ivSeed).digest().subarray(0, 12)
  const cipher = createCipheriv('aes-256-gcm', mfaKey, iv)
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()])
  return [iv, cipher.getAuthTag(), ciphertext].map(value => value.toString('base64url')).join('.')
}
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')
const recoveryCodeHashes = (userId: string, codes: string[]) =>
  JSON.stringify(codes.map(code => sha256(`${userId}:${code}`)))

const at = (day: number, hour = 9) => new Date(Date.UTC(2026, 11, day, hour)).toISOString()
const ms = (day: number, hour = 9) => Date.UTC(2026, 11, day, hour)

const allPermissionIds = [
  'api-tokens:manage',
  'devices:enroll-external',
  'devices:use-external',
  'applications:create',
  'applications:start',
  'applications:stop',
  'applications:delete',
  'applications:update-apk',
  'applications:upload-apk',
  'apks:review',
  'apks:delete',
  'apks:block',
  'applications:change-base-image',
  'applications:use-redroid-images',
  'applications:use-custom-images',
  'applications:change-resources',
  'applications:change-session-limit',
  'applications:change-container-args',
  'applications:configure-egress',
  'applications:use-egress-gateways',
  'applications:use-internet',
  'applications:switch-profile',
  'applications:view-logs',
  'applications:transfer-files',
  'applications:manage-files',
  'applications:sync-clipboard',
  'applications:control-viewer',
  'applications:capture-screenshot',
  'applications:view-backend-details',
  'automations:manage',
  'automations:run',
  'automations:run-adb-shell',
  'automations:manage-network',
  'automations:run-ai'
]
const userPermissions = [
  'applications:create',
  'applications:start',
  'applications:stop',
  'applications:delete',
  'applications:update-apk',
  'applications:upload-apk',
  'applications:use-redroid-images',
  'applications:switch-profile',
  'applications:view-logs',
  'applications:transfer-files',
  'applications:sync-clipboard',
  'applications:control-viewer',
  'applications:capture-screenshot',
  'automations:manage',
  'automations:run',
  'automations:run-ai'
]
const permissions = (ids: string[]) => JSON.stringify(Object.fromEntries(ids.map(id => [id, true])))

const passwordHash = await argon2.hash('fixture-password', {
  type: argon2.argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1
})

mkdirSync(dirname(target), { recursive: true })
const db = new DatabaseSync(target)
try {
  migrateWebDatabase(db)
  const insert = (table: string, row: Record<string, SQLInputValue>) => {
    const columns = Object.keys(row)
    db.prepare(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`).run(
      ...Object.values(row)
    )
  }

  db.exec('BEGIN')
  const groups = [
    ['admins', 'Administrators', 'Full platform access.', permissions(allPermissionIds), { maxOpenApps: null }],
    ['users', 'Users', 'Standard app owners with bounded resources.', permissions(userPermissions), {}],
    [
      'qa-team',
      'QA team',
      'Testers with external devices.',
      permissions([...userPermissions, 'devices:use-external', 'api-tokens:manage']),
      { maxOpenApps: 4, maxSessionSeconds: 7200, maxMemoryMb: 4096, maxCpuCpus: 2.5 }
    ]
  ] as const
  for (const [id, name, description, groupPermissions, quotas] of groups)
    insert('groups', {
      id,
      name,
      description,
      permissions_json: groupPermissions,
      quotas_json: JSON.stringify(quotas),
      created_at: at(1),
      updated_at: at(2)
    })

  const users = [
    { id: 'admin', username: 'admin', name: 'Administrator', groups: ['admins'], mfa: true, disabled: 0, change: 0 },
    {
      id: 'user-alice',
      username: 'alice',
      name: 'Alice Tester',
      groups: ['users', 'qa-team'],
      mfa: true,
      disabled: 0,
      change: 0
    },
    { id: 'user-bob', username: 'bob', name: '', groups: ['users'], mfa: false, disabled: 0, change: 1 },
    { id: 'user-carol', username: 'carol', name: 'Carol', groups: ['users'], mfa: false, disabled: 1, change: 0 }
  ]
  for (const user of users) {
    insert('users', {
      id: user.id,
      username: user.username,
      name: user.name,
      disabled: user.disabled,
      password_change_required: user.change,
      session_version: user.disabled ? 3 : 1,
      avatar_data_url: user.id === 'user-alice' ? 'data:image/png;base64,iVBORw0KGgo=' : null,
      accent_color: user.id === 'admin' ? 'blue' : 'green',
      password_hash: passwordHash,
      mfa_secret_encrypted: user.mfa ? encryptMfaSecret('JBSWY3DPEHPK3PXP', user.id) : null,
      mfa_recovery_codes_json: user.mfa
        ? recoveryCodeHashes(user.id, ['0a1b2c3d-4e5f6a7b', '8c9d0e1f-2a3b4c5d'])
        : '[]',
      created_at: at(1),
      updated_at: at(3)
    })
    user.groups.forEach((groupId, position) =>
      insert('group_memberships', { user_id: user.id, group_id: groupId, position })
    )
  }

  insert('web_settings', {
    id: 1,
    settings_json: JSON.stringify({
      appListRefreshIntervalSeconds: 10,
      removeDataOnDelete: false,
      defaultViewerPreset: 'balanced',
      defaultViewerBitrateMbps: 8,
      defaultViewerKeyboardCaptureEnabled: true,
      defaultViewerSoundEnabled: false,
      aiContextualSuggestionsEnabled: true,
      auditRetentionDays: 90,
      passwordMinimumLength: 12
    }),
    updated_at: at(2)
  })
  insert('auth_state', { id: 1, epoch: '6f1f3c9e-6a55-4d2b-9f0e-0c6b1f7a2d41' })

  for (const [userId, deviceId, openedAt] of [
    ['admin', 'app-chrome', ms(10)],
    ['admin', 'app-maps', ms(9)],
    ['user-alice', 'app-chrome', ms(11)],
    ['user-alice', 'ext-pixel-7', -1]
  ] as const)
    insert('recent_devices', { user_id: userId, device_id: deviceId, opened_at: openedAt })

  const shortcuts = [
    {
      id: '0b9f7c1e-2f43-4d6c-8a1b-1d2e3f4a5b6c',
      user_id: 'user-alice',
      settings: {
        name: 'Log in to staging',
        automationId: 'automation-login',
        presentation: 'open-viewer-on-success',
        inputSettings: { revision: 2, textValues: { account: 'qa-1' }, askBeforeRun: true },
        target: {
          kind: 'managed',
          targetDeviceId: 'app-chrome',
          startPolicy: 'start-if-needed',
          profile: { binding: 'pinned', profileMode: 'persistent', profileName: 'Staging' }
        }
      },
      target_name: 'Chrome',
      workflow_name: 'Log in'
    },
    {
      id: '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f',
      user_id: 'user-alice',
      settings: {
        name: 'Smoke test on Pixel',
        automationId: 'automation-smoke',
        presentation: 'stay-here',
        target: { kind: 'external', targetDeviceId: 'ext-pixel-7' }
      },
      target_name: 'Pixel 7',
      workflow_name: 'Smoke test'
    },
    {
      id: '2d3e4f5a-6b7c-4d8e-9f0a-1b2c3d4e5f6a',
      user_id: 'admin',
      settings: { kind: 'device', name: 'Maps', target: { kind: 'managed', targetDeviceId: 'app-maps' } },
      target_name: 'Maps',
      workflow_name: ''
    }
  ]
  for (const shortcut of shortcuts)
    insert('workflow_shortcuts', {
      ...shortcut,
      revision: 2,
      settings: JSON.stringify(shortcut.settings),
      created_at: at(4),
      updated_at: at(5)
    })

  const auditEvents = [
    ['admin', 'Administrator', 'auth.login.success', 'auth', null, null, null, 'success', {}],
    ['admin', 'Administrator', 'user.create', 'user', 'user', 'user-alice', 'alice', 'success', {}],
    ['user-alice', 'alice', 'application.start', 'application', 'device', 'app-chrome', 'Chrome', 'success', {}],
    [
      'user-alice',
      'alice',
      'application.stop',
      'application',
      'device',
      'app-chrome',
      'Chrome',
      'failure',
      {
        reason: 'timeout'
      }
    ],
    [null, 'system', 'automation.run.finish', 'automation', 'workflow', 'automation-smoke', 'Smoke test', 'success', {}]
  ] as const
  auditEvents.forEach(
    ([actorUserId, actorLabel, action, category, resourceType, resourceId, resourceLabel, outcome, details], index) =>
      insert('audit_events', {
        created_at: at(6, 8 + index),
        actor_user_id: actorUserId,
        actor_label: actorLabel,
        action,
        category,
        resource_type: resourceType,
        resource_id: resourceId,
        resource_label: resourceLabel,
        outcome,
        details_json: JSON.stringify(details),
        source_ip: actorUserId ? '192.0.2.10' : null,
        user_agent: actorUserId ? 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0' : null
      })
  )

  for (const [id, userId] of [
    ['session-admin', 'admin'],
    ['session-alice', 'user-alice']
  ] as const)
    insert('account_sessions', {
      id,
      user_id: userId,
      session_version: 1,
      browser: 'Firefox',
      operating_system: 'Linux',
      signed_in_at: ms(7),
      last_active_at: ms(7, 12),
      expires_at: ms(37)
    })

  insert('api_tokens', {
    id: 'token-ci',
    owner_id: 'user-alice',
    digest: sha256('rbd_fixture_ci_token'),
    name: 'CI pipeline',
    scopes: JSON.stringify(['apps:read', 'workflows:read', 'runs:start']),
    created_at: ms(5),
    expires_at: ms(5) + 365 * 86_400_000,
    last_used_at: ms(7)
  })
  insert('api_tokens', {
    id: 'token-admin',
    owner_id: 'admin',
    digest: sha256('rbd_fixture_admin_token'),
    name: 'Reporting',
    scopes: JSON.stringify(['apps:read']),
    created_at: ms(6),
    expires_at: ms(6) + 30 * 86_400_000,
    last_used_at: null
  })

  insert('login_rate_limits', { key_hash: sha256('login:bob'), attempt_count: 3, reset_at: ms(7, 10) })
  insert('mfa_setup_tokens', {
    user_id: 'user-bob',
    encrypted_secret: encryptMfaSecret('KRSXG5CTMVRXEZLU', 'setup-user-bob'),
    expires_at: ms(7, 10)
  })

  const job = { request_id: 'request-1', created_at: ms(7), next_attempt_at: ms(7, 10), attempts: 1 }
  insert('web_maintenance_jobs', {
    ...job,
    id: 'job-revoke',
    kind: 'viewer-revocation',
    user_ids_json: JSON.stringify({ userIds: ['user-carol'], completed: ['managed'] })
  })
  insert('web_maintenance_jobs', { ...job, id: 'job-delete', kind: 'device-deletion', device_id: 'app-old' })
  insert('web_maintenance_jobs', {
    ...job,
    id: 'job-delete-external',
    kind: 'external-device-deletion',
    device_id: 'ext-old'
  })

  // Added in v0.8.0: account policy, account activity and each account's language.
  db.prepare("UPDATE users SET locale = 'pl', locale_source = 'user' WHERE id = 'user-alice'").run()
  insert('account_policy', {
    id: 1,
    policy_json: JSON.stringify({
      lockoutAttempts: 5,
      lockoutWindowMinutes: 30,
      sourceAttemptLimit: 50,
      mfaRequirement: 'admins',
      mfaGraceDays: 14,
      sessionLifetimeDays: 30,
      sessionIdleTimeoutHours: 24,
      maxSessionsPerUser: 5,
      apiTokenMaxExpiryDays: 365,
      defaultGroupIds: ['users'],
      newUsersChangePassword: true,
      disableInactiveAfterDays: 180,
      usersEditAvatar: true,
      mfaRequiredSince: ms(2)
    }),
    updated_at: ms(2)
  })
  for (const [userId, lastActiveAt] of [
    ['admin', ms(7, 12)],
    ['user-alice', ms(7, 12)],
    ['user-bob', ms(3)]
  ] as const)
    insert('account_activity', { user_id: userId, last_active_at: lastActiveAt })
  db.exec('COMMIT')
  db.exec('VACUUM')
} finally {
  db.close()
}
process.stdout.write(`Wrote ${target}\n`)
