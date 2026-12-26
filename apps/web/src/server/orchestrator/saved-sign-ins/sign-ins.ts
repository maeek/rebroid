import { savedSignInSchema, savedSignInsSchema, saveSignInSchema } from '@rebroid/core/contracts/saved-sign-ins'
import 'server-only'
import { z } from 'zod'
import { auditActorLabel, type AuditActor } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { getCurrentUser } from '@/server/auth/authorization'
import { forbiddenError } from '@/server/auth/permission-errors'
import { parseRouteInput } from '@/server/http/route-input'
import { readWhileOn, requireFeature } from '@/server/orchestrator/features'
import { mayUseSavedSignIns } from '@/shared/permissions/saved-sign-ins'
import { encodePathSegment } from '../path-segment'
import { emptyRequest, jsonRequest, requestVoid } from '../request'
import type { SavedSignIn, SavedSignIns } from '@rebroid/core/contracts/saved-sign-ins'

const root = '/saved-sign-ins'
const signInPath = (id: string) => `${root}/${encodePathSegment(id)}`
const invalidSignIn = 'Check the sign-in and try again.'

/** Everybody works on their own sign-ins only, administrators too. */
const scoped = ({ id }: { id: string }) => ({ headers: { 'x-rebroid-sign-in-owner': id } })

const authorize = async () => {
  const user = await getCurrentUser('api')
  if (!mayUseSavedSignIns(user.effectivePermissions, user.isPlatformAdmin))
    throw forbiddenError('You do not have permission to do that.', 'errors.forbidden')
  return user
}

const parseId = (value: string) => parseRouteInput(z.uuid(), value, 'Invalid sign-in.')

/** Names the sign-in only. What it holds never reaches the log. */
const record = (
  user: AuditActor,
  action: 'create' | 'update' | 'delete',
  { id, name }: { id: string; name?: string },
  details?: Record<string, unknown>
) =>
  recordAuditEvent({
    actorUserId: user.id,
    actorLabel: auditActorLabel(user),
    category: 'saved_sign_in',
    action: `saved_sign_in.${action}`,
    resourceType: 'saved_sign_in',
    resourceId: id,
    resourceLabel: name,
    details
  })

/** The account's saved sign-ins: none while remote desktops are off. */
export const readSavedSignIns = async (): Promise<SavedSignIns> => {
  const user = await authorize()
  return readWhileOn('feature.remote-desktops', () => emptyRequest(root, savedSignInsSchema, scoped(user)), {
    signIns: []
  })
}

export const createSavedSignIn = async (input: unknown): Promise<SavedSignIn> => {
  const user = await authorize()
  await requireFeature('feature.remote-desktops', 'api')
  const signIn = parseRouteInput(saveSignInSchema, input, invalidSignIn)
  const saved = await jsonRequest(root, 'POST', signIn, savedSignInSchema, scoped(user))
  record(user, 'create', saved)
  return saved
}

/** Without a password or key in the input, the saved one stays. */
export const changeSavedSignIn = async (idParam: string, input: unknown): Promise<SavedSignIn> => {
  const user = await authorize()
  await requireFeature('feature.remote-desktops', 'api')
  const id = parseId(idParam)
  const signIn = parseRouteInput(saveSignInSchema, input, invalidSignIn)
  const saved = await jsonRequest(signInPath(id), 'PUT', signIn, savedSignInSchema, scoped(user))
  record(user, 'update', saved, { replaced: signIn.secret !== undefined })
  return saved
}

/** Possible also without the permission or the feature, so that nobody is kept from taking back what they saved. */
export const deleteSavedSignIn = async (idParam: string) => {
  const user = await getCurrentUser('api')
  const id = parseId(idParam)
  await requestVoid(signInPath(id), { method: 'DELETE', ...scoped(user) })
  record(user, 'delete', { id })
}
