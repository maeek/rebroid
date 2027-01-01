import 'server-only'
import { z } from 'zod'
import { apiTokenScopes, type ApiTokenScope, type ApiTokenSummary } from '@/shared/contracts/api-token'
import { getDatabase } from './database'

const scopeList = z.array(z.enum(apiTokenScopes)).nonempty()
type TokenRow = Omit<ApiTokenSummary, 'scopes'> & { scopes: string; ownerId: string }
const summaryColumns = 'id, name, scopes, created_at AS createdAt, expires_at AS expiresAt, last_used_at AS lastUsedAt'

const summary = ({ id, name, scopes, createdAt, expiresAt, lastUsedAt }: TokenRow): ApiTokenSummary => ({
  id,
  name,
  scopes: scopeList.parse(JSON.parse(scopes)),
  createdAt,
  expiresAt,
  lastUsedAt
})

export const listPersonalApiTokens = (ownerId: string) =>
  getDatabase()
    .prepare<[string], TokenRow>(
      `SELECT ${summaryColumns} FROM api_tokens WHERE owner_id = ? ORDER BY created_at DESC, id`
    )
    .all(ownerId)
    .map(summary)

/** The tokens of every account that have a scope and did not expire, with the id of their owner. */
export const listApiTokensWithScope = (scope: ApiTokenScope) =>
  getDatabase()
    .prepare<[number, string], TokenRow>(
      `SELECT ${summaryColumns}, owner_id AS ownerId FROM api_tokens
      WHERE expires_at > ? AND EXISTS (SELECT 1 FROM json_each(api_tokens.scopes) WHERE value = ?)
      ORDER BY name COLLATE NOCASE, id`
    )
    .all(Date.now(), scope)
    .map(row => ({ ownerId: row.ownerId, token: summary(row) }))

export const insertPersonalApiToken = (
  ownerId: string,
  digest: string,
  token: ApiTokenSummary,
  authorize: () => void
) => {
  const db = getDatabase()
  db.transaction(() => {
    authorize()
    db.prepare(
      `INSERT INTO api_tokens (id, owner_id, digest, name, scopes, created_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(token.id, ownerId, digest, token.name, JSON.stringify(token.scopes), token.createdAt, token.expiresAt)
  }).immediate()
}

export const deletePersonalApiToken = (ownerId: string, tokenId: string, authorize: () => void) => {
  const db = getDatabase()
  return db
    .transaction(() => {
      authorize()
      return db.prepare('DELETE FROM api_tokens WHERE id = ? AND owner_id = ?').run(tokenId, ownerId).changes > 0
    })
    .immediate()
}

type CredentialLookup = { digest: string } | { id: string; ownerId: string }

export const readPersonalTokenAccess = <T>(
  lookup: CredentialLookup,
  authorize: (token: ApiTokenSummary, ownerId: string) => T
) => {
  const db = getDatabase()
  const now = Date.now()
  const access = db.transaction(() => {
    const select = `SELECT ${summaryColumns}, owner_id AS ownerId FROM api_tokens WHERE expires_at > ? AND `
    const row =
      'digest' in lookup
        ? db.prepare<[number, string], TokenRow>(select + 'digest = ?').get(now, lookup.digest)
        : db
            .prepare<[number, string, string], TokenRow>(select + 'id = ? AND owner_id = ?')
            .get(now, lookup.id, lookup.ownerId)
    if (!row) return null
    const actor = authorize(summary(row), row.ownerId)
    return { actor, id: row.id, lastUsedAt: row.lastUsedAt }
  })()
  if (!access) return null
  const touchBefore = now - 300_000
  if ('digest' in lookup && (access.lastUsedAt === null || access.lastUsedAt <= touchBefore))
    db.prepare(
      'UPDATE api_tokens SET last_used_at = ? WHERE id = ? AND (last_used_at IS NULL OR last_used_at <= ?)'
    ).run(now, access.id, touchBefore)
  return access.actor
}
