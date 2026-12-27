'use server'

import { saveWorkspaceTemplateSchema } from '@rebroid/core/contracts/container-workspaces'
import { z } from 'zod'
import { runBulk } from '@/server/actions/run-bulk'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { userService } from '@/server/auth/user'
import { PublicActionError } from '@/server/errors/public-action-error'
import { recordTemplateEvent } from './audit'
import { authorizeWorkspaceTemplates } from './caller'
import { containerWorkspacesClient as client } from './client'
import { templateSaveError } from './template-errors'
import type { AuditActor } from '@/server/audit/actor-label'
import type { SaveWorkspaceTemplateInput, WorkspaceTemplate } from '@/shared/contracts/container-workspaces'

const target = z.uuid()

/** Variables and commands may hold what is nobody else's business, so the log has neither. */
const recordSaved = (
  user: AuditActor,
  action: 'create' | 'update',
  saved: WorkspaceTemplate,
  { enabled, audience, image }: SaveWorkspaceTemplateInput
) =>
  recordTemplateEvent(user, action, saved, {
    enabled,
    audience,
    image: image.source === 'own' ? image.reference : image.id
  })

/** The orchestrator does not know the groups of accounts, so what it is told is checked here. */
const assertGroupsExist = async ({ audience, groupIds }: SaveWorkspaceTemplateInput) => {
  if (audience !== 'groups') return
  const known = new Set((await userService.listGroups()).map(({ id }) => id))
  if (groupIds.every(id => known.has(id))) return
  throw new PublicActionError('A selected group no longer exists. Reload and try again.', {
    code: 'validation',
    status: 422,
    messageKey: 'errors.containerWorkspaces.groupMissing'
  })
}

const offer = z.strictObject({ id: target, enabled: z.boolean() })

/** Null for settings that this release cannot read, because a save replaces everything. */
const offerRequest = (
  { name, description, image, home, containersPerUser, management }: WorkspaceTemplate,
  enabled: boolean,
  groups: readonly { id: string }[]
) => {
  if (!management?.settings) return null
  const { audience, groupIds, imageReference, settings } = management
  return {
    name,
    description,
    enabled,
    image: image.id === null ? { source: 'own', reference: imageReference } : { source: 'catalogue', id: image.id },
    home,
    containersPerUser,
    audience,
    // Groups that were deleted since then give nobody access, and a save refuses them.
    groupIds: groupIds.filter(id => groups.some(group => group.id === id)),
    settings
  }
}

/** Creates a template, or replaces the one with this id. A change applies when its containers start next. */
export const saveWorkspaceTemplateAction = async (id: string | null, template: SaveWorkspaceTemplateInput) =>
  runSafeAction<WorkspaceTemplate>(
    async () => {
      const { user, caller } = await authorizeWorkspaceTemplates()
      const input = parseActionInput(saveWorkspaceTemplateSchema, template)
      await assertGroupsExist(input)
      const templateId = id === null ? null : parseActionInput(target, id)
      const saved = await (
        templateId === null ? client.createTemplate(caller, input) : client.updateTemplate(caller, templateId, input)
      ).catch((error: unknown) => {
        throw templateSaveError(error)
      })
      recordSaved(user, templateId === null ? 'create' : 'update', saved, input)
      return saved
    },
    { fallbackMessage: 'Could not save the workspace.' }
  )

/** Offers a template or stops offering it. The rest stays as it is stored now, whatever the page of the caller shows. */
export const offerWorkspaceTemplateAction = async (id: string, enabled: boolean) =>
  runSafeAction<WorkspaceTemplate>(
    async () => {
      const { user, caller } = await authorizeWorkspaceTemplates()
      const input = parseActionInput(offer, { id, enabled })
      const stored = await client.getTemplate(caller, input.id)
      const request = offerRequest(stored, input.enabled, await userService.listGroups())
      if (!request)
        throw new PublicActionError(
          'The saved settings of this workspace cannot be read. Open it and save it again first.',
          {
            code: 'conflict',
            status: 409,
            messageKey: 'errors.containerWorkspaces.settingsUnreadable'
          }
        )
      const template = parseActionInput(saveWorkspaceTemplateSchema, request)
      const saved = await client.updateTemplate(caller, input.id, template)
      recordSaved(user, 'update', saved, template)
      return saved
    },
    { fallbackMessage: 'Could not save the workspace.' }
  )

/** Deletes a template. Containers made from it stay, and cannot start again. */
export const deleteWorkspaceTemplateAction = async (id: string) =>
  runSafeAction(
    async () => {
      const { user, caller } = await authorizeWorkspaceTemplates()
      const templateId = parseActionInput(target, id)
      const template = await client.getTemplate(caller, templateId)
      await client.deleteTemplate(caller, templateId)
      recordTemplateEvent(user, 'delete', template)
    },
    { fallbackMessage: 'Could not delete the workspace.' }
  )

export const offerWorkspaceTemplatesAction = async (ids: string[], enabled: boolean) =>
  runBulk(ids, id => offerWorkspaceTemplateAction(id, enabled))

export const deleteWorkspaceTemplatesAction = async (ids: string[]) => runBulk(ids, deleteWorkspaceTemplateAction)
