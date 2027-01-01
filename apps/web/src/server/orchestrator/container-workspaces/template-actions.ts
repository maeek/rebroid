'use server'

import { saveWorkspaceTemplateSchema } from '@rebroid/core/contracts/container-workspaces'
import { z } from 'zod'
import { runBulk } from '@/server/actions/run-bulk'
import { serverAction } from '@/server/actions/server-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { userService } from '@/server/auth/user'
import { PublicActionError } from '@/server/errors/public-action-error'
import { recordTemplateEvent } from './audit'
import { authorizeWorkspaceTemplates } from './caller'
import { containerWorkspacesClient as client } from './client'
import { templateSaveError } from './template-errors'
import { savedTemplateRequest } from './template-requests'
import type { AuditActor } from '@/server/audit/actor-label'
import type { SaveWorkspaceTemplateInput, WorkspaceTemplate } from '@/shared/contracts/container-workspaces'

const templateId = z.uuid()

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

/** Creates a template, or replaces the one with this id. A change applies when its containers start next. */
export const saveWorkspaceTemplateAction = serverAction({
  access: authorizeWorkspaceTemplates,
  input: saveWorkspaceTemplateSchema.extend({ id: templateId.nullable() }),
  failure: 'Could not save the workspace.',
  run: async ({ id, ...input }, { user, caller }) => {
    await assertGroupsExist(input)
    const saved = await (
      id === null ? client.createTemplate(caller, input) : client.updateTemplate(caller, id, input)
    ).catch((error: unknown) => {
      throw templateSaveError(error)
    })
    recordSaved(user, id === null ? 'create' : 'update', saved, input)
    return saved
  }
})

/** Offers a template or stops offering it. The rest stays as it is stored now, whatever the page of the caller shows. */
export const offerWorkspaceTemplateAction = serverAction({
  access: authorizeWorkspaceTemplates,
  input: z.strictObject({ id: templateId, enabled: z.boolean() }),
  failure: 'Could not save the workspace.',
  run: async ({ id, enabled }, { user, caller }) => {
    const saved = savedTemplateRequest(await client.getTemplate(caller, id), await userService.listGroups())
    const template = parseActionInput(saveWorkspaceTemplateSchema, { ...saved, enabled })
    const offered = await client.updateTemplate(caller, id, template)
    recordSaved(user, 'update', offered, template)
    return offered
  }
})

/** Deletes a template. Containers made from it stay, and cannot start again. */
export const deleteWorkspaceTemplateAction = serverAction({
  access: authorizeWorkspaceTemplates,
  input: templateId,
  failure: 'Could not delete the workspace.',
  run: async (id, { user, caller }) => {
    const template = await client.getTemplate(caller, id)
    await client.deleteTemplate(caller, id)
    recordTemplateEvent(user, 'delete', template)
  }
})

export const offerWorkspaceTemplatesAction = async (ids: string[], enabled: boolean) =>
  runBulk(ids, id => offerWorkspaceTemplateAction({ id, enabled }))

export const deleteWorkspaceTemplatesAction = async (ids: string[]) => runBulk(ids, deleteWorkspaceTemplateAction)
