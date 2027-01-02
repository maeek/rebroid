import { isDeepStrictEqual } from 'node:util'
import { unknownAssistant } from '@rebroid/core/access/assistant-mark'
import 'server-only'
import { assistantTools, type AssistantChange, type AssistantSummary } from '@/shared/contracts/assistant'
import { shellRules } from '@/shared/model/settings/access-rules'
import { fullAssistantAccess, type AssistantAccess } from '@/shared/model/settings/assistant-access'
import { assistantRuleIds, type AssistantRules } from '@/shared/model/settings/assistant-rules'
import { mergeAssistantRules } from './access-rules-repository'
import { getDatabase } from './database'

/**
 * The AI assistants of every account. One that is disconnected has no digest and stays, because the workflows and
 * schedules that it changed last keep to what it was allowed.
 */

type AssistantRow = {
  id: string
  ownerId: string
  name: string
  tool: string
  accessJson: string | null
  createdAt: number
  expiresAt: number
  lastUsedAt: number | null
}

const columns = `id, owner_id AS ownerId, name, tool, access_json AS accessJson, created_at AS createdAt,
  expires_at AS expiresAt, last_used_at AS lastUsedAt`

/** What a stored document does not know, such as a rule of a later version, is off. */
const readAccess = (json: string | null): AssistantAccess | null => {
  if (json === null) return null
  const { assistantRules, shell } = (JSON.parse(json) ?? {}) as { assistantRules?: unknown; shell?: unknown }
  const stored = new Map<string, unknown>(Object.entries(assistantRules ?? {}))
  return {
    assistantRules: Object.fromEntries(assistantRuleIds.map(id => [id, stored.get(id) === true])) as AssistantRules,
    shell: shellRules.find(rule => rule === shell) ?? 'off'
  }
}

/** Without a document everything that the administrator allows holds, also what a later version adds. */
const accessDocument = (access: AssistantAccess | null) =>
  access === null || isDeepStrictEqual(access, fullAssistantAccess) ? null : JSON.stringify(access)

const summary = ({ id, name, tool, accessJson, createdAt, expiresAt, lastUsedAt }: AssistantRow): AssistantSummary => ({
  id,
  name,
  tool: assistantTools.find(known => known === tool) ?? 'other',
  access: readAccess(accessJson),
  createdAt,
  expiresAt,
  lastUsedAt
})

const withOwner = (row: AssistantRow) => ({ ownerId: row.ownerId, assistant: summary(row) })

/** The connected assistants of one account, newest first. One whose token expired is still there, to be renewed. */
export const listAssistants = (ownerId: string) =>
  getDatabase()
    .prepare<[string], AssistantRow>(
      `SELECT ${columns} FROM assistants WHERE owner_id = ? AND digest IS NOT NULL ORDER BY created_at DESC, id`
    )
    .all(ownerId)
    .map(summary)

export const listEveryAssistant = () =>
  getDatabase()
    .prepare<[], AssistantRow>(
      `SELECT ${columns} FROM assistants WHERE digest IS NOT NULL ORDER BY name COLLATE NOCASE, id`
    )
    .all()
    .map(withOwner)

const connected = (id: string) =>
  getDatabase()
    .prepare<[string], AssistantRow>(`SELECT ${columns} FROM assistants WHERE id = ? AND digest IS NOT NULL`)
    .get(id)

export const findAssistant = (id: string) => {
  const row = connected(id)
  return row ? withOwner(row) : null
}

/**
 * What an assistant may do, also after it was disconnected. Undefined when its account has none with this id, which
 * then may do nothing.
 */
export const readLimitsOfAssistant = (
  ownerId: string,
  id: string
): { name: string | null; access: AssistantAccess | null } | undefined => {
  if (id === unknownAssistant) return { name: null, access: null }
  const row = getDatabase()
    .prepare<[string, string], Pick<AssistantRow, 'name' | 'accessJson'>>(
      'SELECT name, access_json AS accessJson FROM assistants WHERE id = ? AND owner_id = ?'
    )
    .get(id, ownerId)
  return row && { name: row.name, access: readAccess(row.accessJson) }
}

export const insertAssistant = (
  ownerId: string,
  digest: string,
  { id, name, tool, access, createdAt, expiresAt }: AssistantSummary,
  authorize: () => void
) => {
  const db = getDatabase()
  db.transaction(() => {
    authorize()
    db.prepare(
      `INSERT INTO assistants (id, owner_id, name, tool, access_json, digest, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, ownerId, name, tool, accessDocument(access), digest, createdAt, expiresAt)
  }).immediate()
}

/** Gives the assistant another token, which ends the one before. */
export const renewAssistantToken = (
  ownerId: string,
  id: string,
  { digest, expiresAt }: { digest: string; expiresAt: number },
  authorize: () => void
) => {
  const db = getDatabase()
  return db
    .transaction(() => {
      authorize()
      const row = db
        .prepare<[string, number, string, string], AssistantRow>(
          `UPDATE assistants SET digest = ?, expires_at = ? WHERE id = ? AND owner_id = ? AND digest IS NOT NULL
           RETURNING ${columns}`
        )
        .get(digest, expiresAt, id, ownerId)
      return row ? summary(row) : null
    })
    .immediate()
}

/** Puts a change on top of what is stored now, as two open pages can change different rules. */
export const changeAssistant = (ownerId: string, id: string, { name, assistantRules, shell }: AssistantChange) => {
  const db = getDatabase()
  return db
    .transaction(() => {
      const row = connected(id)
      if (row?.ownerId !== ownerId) return null
      const before = summary(row)
      const current = before.access ?? fullAssistantAccess
      const access: AssistantAccess = {
        assistantRules: mergeAssistantRules(current.assistantRules, assistantRules ?? {}),
        shell: shell ?? current.shell
      }
      const document = accessDocument(access)
      const after = { ...before, name: name ?? before.name, access: readAccess(document) }
      db.prepare('UPDATE assistants SET name = ?, access_json = ? WHERE id = ?').run(after.name, document, id)
      return { before, after }
    })
    .immediate()
}

/** Takes the token away. What the assistant was allowed stays for what it changed. */
export const disconnectAssistant = (id: string) =>
  getDatabase()
    .prepare('UPDATE assistants SET digest = NULL, expires_at = MIN(expires_at, ?) WHERE id = ? AND digest IS NOT NULL')
    .run(Date.now(), id).changes > 0

type CredentialLookup = { digest: string } | { id: string; ownerId: string }

/** The assistant behind a token that is still accepted, or by its id. A token that opened something counts as used. */
export const readAssistantCredential = <T>(
  lookup: CredentialLookup,
  authorize: (assistant: AssistantSummary, ownerId: string) => T
) => {
  const db = getDatabase()
  const now = Date.now()
  const access = db.transaction(() => {
    const select = `SELECT ${columns} FROM assistants WHERE digest IS NOT NULL AND expires_at > ? AND `
    const row =
      'digest' in lookup
        ? db.prepare<[number, string], AssistantRow>(select + 'digest = ?').get(now, lookup.digest)
        : db
            .prepare<[number, string, string], AssistantRow>(select + 'id = ? AND owner_id = ?')
            .get(now, lookup.id, lookup.ownerId)
    return row ? { actor: authorize(summary(row), row.ownerId), row } : null
  })()
  if (!access) return null
  const { id, lastUsedAt } = access.row
  const touchBefore = now - 300_000
  if ('digest' in lookup && (lastUsedAt === null || lastUsedAt <= touchBefore))
    db.prepare(
      'UPDATE assistants SET last_used_at = ? WHERE id = ? AND (last_used_at IS NULL OR last_used_at <= ?)'
    ).run(now, id, touchBefore)
  return access.actor
}

export const isAssistantDigest = (digest: string) =>
  getDatabase().prepare<[string], { found: 1 }>('SELECT 1 AS found FROM assistants WHERE digest = ?').get(digest) !==
  undefined
