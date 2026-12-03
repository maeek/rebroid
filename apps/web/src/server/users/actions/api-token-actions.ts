'use server'

import { runSafeAction } from '@/server/actions/safe-action'
import { recordAuditEvent } from '@/server/audit/events'
import { issueApiToken, revokeApiToken } from '@/server/auth/api-tokens'
import { getCurrentSessionIdentity, getCurrentUser } from '@/server/auth/authorization'
import type { CreateApiTokenInput } from '@/shared/contracts/api-token'

export const generateApiTokenAction = async (input: CreateApiTokenInput) =>
  runSafeAction(
    async () => {
      const user = await getCurrentUser()
      const issued = issueApiToken(await getCurrentSessionIdentity(), input)
      recordAuditEvent({
        actorUserId: user.id,
        actorLabel: user.name,
        category: 'auth',
        action: 'auth.api_token.create',
        resourceType: 'api-token',
        resourceId: issued.token.id,
        details: { scopes: issued.token.scopes, expiresAt: issued.token.expiresAt }
      })
      return issued
    },
    { fallbackMessage: 'Could not generate the API token.', logLabel: 'generateApiTokenAction failed' }
  )

export const revokeApiTokenAction = async (tokenId: string) =>
  runSafeAction(
    async () => {
      const user = await getCurrentUser()
      const removed = revokeApiToken(await getCurrentSessionIdentity(), tokenId)
      if (removed)
        recordAuditEvent({
          actorUserId: user.id,
          actorLabel: user.name,
          category: 'auth',
          action: 'auth.api_token.revoke',
          resourceType: 'api-token',
          resourceId: tokenId
        })
      return removed
    },
    { fallbackMessage: 'Could not revoke the API token.', logLabel: 'revokeApiTokenAction failed' }
  )
