// Runs under Next, Vitest and plain Node (the restore CLI), so it imports only relative `.ts` files.
import type { WebDatabaseDriver } from './runner.ts'

/**
 * The scopes that a token needed for everything that a rule covers, as the release before had it. A rule without any
 * needed only `machines:control`, which made the token one of an assistant.
 */
const scopesOfRules: Readonly<Record<string, readonly string[]>> = {
  'screen.see': [],
  'screen.input': [],
  'screen.clipboard': [],
  'android.read': ['apps:read'],
  'android.readLog': ['apps:read', 'apps:files'],
  'android.power': ['apps:write'],
  'android.apps': ['apps:write'],
  'android.files': ['apps:read', 'apps:write', 'apps:files'],
  'android.create': ['apps:read', 'apps:write'],
  'android.update': ['apps:write'],
  'android.network': ['apps:read', 'apps:write'],
  'android.removeApps': [],
  'android.deleteFiles': ['apps:write', 'apps:files'],
  'android.delete': ['apps:write'],
  'phones.read': ['devices:read'],
  'phones.readLog': [],
  'phones.connect': ['devices:write'],
  'phones.apps': [],
  'phones.files': [],
  'phones.enroll': ['devices:read', 'devices:write'],
  'phones.removeApps': [],
  'phones.deleteFiles': [],
  'vm.read': ['virtual-machines:read'],
  'vm.start': ['virtual-machines:use'],
  'vm.stop': ['virtual-machines:use'],
  'vm.snapshot': ['virtual-machines:use'],
  'vm.create': ['virtual-machines:write'],
  'vm.setUp': ['virtual-machines:write'],
  'vm.update': ['virtual-machines:write'],
  'vm.forceOff': ['virtual-machines:use'],
  'vm.revert': ['virtual-machines:use'],
  'vm.delete': ['virtual-machines:write'],
  'vm.templates': ['virtual-machines:write'],
  'workspace.read': ['container-workspaces:read', 'container-workspaces:use'],
  'workspace.create': ['container-workspaces:write'],
  'workspace.start': ['container-workspaces:use'],
  'workspace.stop': ['container-workspaces:use'],
  'workspace.update': ['container-workspaces:write'],
  'workspace.delete': ['container-workspaces:write'],
  'workspace.templates': ['container-workspaces:write'],
  'remote.read': ['remote-desktops:read'],
  'remote.write': ['remote-desktops:write'],
  'remote.delete': ['remote-desktops:write'],
  'apk.read': ['apks:read'],
  'apk.upload': ['apks:write'],
  'apk.review': ['apks:read', 'apks:write'],
  'apk.delete': ['apks:write'],
  'workflow.read': ['workflows:read', 'runs:read', 'webhooks:read'],
  'workflow.run': ['runs:start', 'runs:cancel'],
  'workflow.write': ['workflows:write'],
  'workflow.triggers': ['workflows:write', 'webhooks:write'],
  'workflow.delete': ['workflows:write'],
  'notification.send': ['notifications:send'],
  'ai.use': [],
  'docker.read': ['docker:read'],
  'docker.power': ['containers:use', 'platform:write'],
  'docker.update': ['docker:write'],
  'docker.write': ['docker:write'],
  'docker.remove': ['docker:write'],
  'docker.removeData': ['docker:write'],
  'host.read': ['hosts:read'],
  'host.reconnect': ['hosts:write'],
  'host.write': ['hosts:write'],
  'host.remove': ['hosts:write'],
  'admin.read': ['platform:read', 'platform:manage', 'users:read', 'groups:read', 'audit:read'],
  'admin.backup': ['platform:write', 'platform:manage'],
  'admin.maintenance': ['platform:write', 'platform:manage'],
  'admin.users': ['users:write', 'groups:write'],
  'admin.settings': ['platform:write', 'platform:manage'],
  'admin.features': ['platform:write'],
  'admin.deleteBackup': ['platform:write', 'platform:manage'],
  'admin.delete': ['platform:write', 'platform:manage', 'users:write', 'groups:write']
}

type TokenRow = {
  id: string
  owner_id: string
  name: string
  scopes: string
  digest: string
  created_at: number
  expires_at: number
  last_used_at: number | null
  limits_json: string | null
}

const tighterShell = (own: unknown, hasScope: boolean) => {
  if (!hasScope) return 'off'
  return own === undefined ? 'any' : own
}

/** What the scopes of the token and the limits of its owner left. What a token had only a part of is off. */
const accessOf = (scopes: readonly string[], limits: { assistantRules?: Record<string, boolean>; shell?: string }) => ({
  assistantRules: Object.fromEntries(
    Object.entries(scopesOfRules).map(([rule, needed]) => [
      rule,
      needed.every(scope => scopes.includes(scope)) && limits.assistantRules?.[rule] !== false
    ])
  ),
  shell: tighterShell(limits.shell, scopes.includes('machines:shell'))
})

/** Makes an assistant of each token that was one. The assistant that has it stays connected. */
export const moveAssistantTokens = (db: WebDatabaseDriver) => {
  const tokens = db
    .prepare(
      `SELECT api_tokens.*, limits_json FROM api_tokens LEFT JOIN own_assistant_limits ON user_id = owner_id
       WHERE EXISTS (SELECT 1 FROM json_each(api_tokens.scopes) WHERE value = 'machines:control')`
    )
    .all() as TokenRow[]
  const insert = db.prepare(
    `INSERT INTO assistants (id, owner_id, name, tool, access_json, digest, created_at, expires_at, last_used_at)
     VALUES (?, ?, ?, 'other', ?, ?, ?, ?, ?)`
  )
  for (const token of tokens) {
    const access = accessOf(
      JSON.parse(token.scopes) as string[],
      JSON.parse(token.limits_json ?? '{}') as Parameters<typeof accessOf>[1]
    )
    insert.run(
      token.id,
      token.owner_id,
      token.name,
      JSON.stringify(access),
      token.digest,
      token.created_at,
      token.expires_at,
      token.last_used_at
    )
    db.prepare('DELETE FROM api_tokens WHERE id = ?').run(token.id)
  }
  // The scope for shell commands did nothing alone, and no longer exists.
  db.exec(`
    DELETE FROM api_tokens
      WHERE NOT EXISTS (SELECT 1 FROM json_each(api_tokens.scopes) WHERE value <> 'machines:shell');
    UPDATE api_tokens SET scopes = (SELECT json_group_array(value) FROM json_each(api_tokens.scopes) WHERE value <> 'machines:shell')
      WHERE EXISTS (SELECT 1 FROM json_each(api_tokens.scopes) WHERE value = 'machines:shell');
  `)
}
