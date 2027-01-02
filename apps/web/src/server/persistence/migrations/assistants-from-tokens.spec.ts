import Database from 'better-sqlite3'
import { expect, it } from 'vitest'
import { assistantRuleIds } from '@/shared/model/settings/assistant-rules'
import { moveAssistantTokens } from './assistants-from-tokens'

it('makes an assistant of each token that was one, with no more than its scopes and its owner allowed', () => {
  const db = new Database(':memory:')
  db.exec(`
    CREATE TABLE api_tokens (id, owner_id, name, scopes, digest, created_at, expires_at, last_used_at);
    CREATE TABLE own_assistant_limits (user_id, limits_json);
    CREATE TABLE assistants (id, owner_id, name, tool, access_json, digest, created_at, expires_at, last_used_at);
    INSERT INTO own_assistant_limits VALUES ('anna', '{"assistantRules":{"vm.stop":false,"vm.start":true},"shell":"listed"}');
  `)
  const add = (id: string, owner: string, ...scopes: string[]) =>
    db
      .prepare('INSERT INTO api_tokens VALUES (?, ?, ?, ?, ?, 1, 2, NULL)')
      .run(id, owner, `Name of ${id}`, JSON.stringify(scopes), `digest-${id}`)
  add('limited', 'anna', 'machines:control', 'machines:shell', 'virtual-machines:use')
  add('reader', 'ben', 'machines:control', 'virtual-machines:read')
  add('script', 'ben', 'runs:read', 'machines:shell')
  add('nothing', 'ben', 'machines:shell')
  add('plain', 'ben', 'docker:read')

  moveAssistantTokens(db)

  expect(db.prepare('SELECT id, scopes FROM api_tokens ORDER BY id').all()).toEqual([
    { id: 'plain', scopes: '["docker:read"]' },
    { id: 'script', scopes: '["runs:read"]' }
  ])
  const assistants = db.prepare('SELECT * FROM assistants ORDER BY id').all() as Array<Record<string, unknown>>
  expect(assistants).toMatchObject([
    { id: 'limited', owner_id: 'anna', name: 'Name of limited', digest: 'digest-limited', expires_at: 2 },
    { id: 'reader', owner_id: 'ben' }
  ])
  const [limited, reader] = assistants.map(
    ({ access_json: json }) => JSON.parse(json as string) as { assistantRules: Record<string, boolean>; shell: string }
  )
  expect(limited.shell).toBe('listed')
  expect(limited.assistantRules).toMatchObject({
    'screen.see': true,
    'vm.start': true,
    'vm.stop': false,
    'vm.read': false,
    'vm.delete': false
  })
  expect(reader.shell).toBe('off')
  expect(reader.assistantRules).toMatchObject({ 'vm.read': true, 'vm.start': false })
  // A rule that was forgotten would be off for everybody without a word.
  expect(Object.keys(limited.assistantRules).toSorted()).toEqual(assistantRuleIds.toSorted())
})
