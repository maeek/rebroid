'use server'

import {
  createContainerWorkspaceSchema,
  deleteContainerWorkspaceSchema
} from '@rebroid/core/contracts/container-workspaces'
import { z } from 'zod'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { recordWorkspaceEvent } from './audit'
import { authorizeContainerWorkspaces } from './caller'
import { containerWorkspacesClient as client } from './client'
import { startError } from './template-errors'
import type { PublicUser } from '@/shared/contracts/auth-user'
import type {
  ContainerWorkspace,
  CreateContainerWorkspaceInput,
  DeleteContainerWorkspaceInput
} from '@/shared/contracts/container-workspaces'

const target = z.uuid()
/** A start that names to administrators what of the template does not fit the deployment. */
const started = (user: Pick<PublicUser, 'isPlatformAdmin'>, start: Promise<ContainerWorkspace>) =>
  start.catch((error: unknown) => {
    throw startError(error, user.isPlatformAdmin)
  })

const deleteInput = z.strictObject({ id: target, removal: deleteContainerWorkspaceSchema })

/** Makes a workspace of the account's own from a template, and starts it. */
export const createContainerWorkspaceAction = async (input: CreateContainerWorkspaceInput) =>
  runSafeAction<ContainerWorkspace>(
    async () => {
      const { user, caller } = await authorizeContainerWorkspaces('create')
      const parsed = parseActionInput(createContainerWorkspaceSchema, input)
      const workspace = await started(user, client.create(caller, parsed, user.effectiveQuotas.maxOpenApps))
      recordWorkspaceEvent(user, 'create', workspace, { templateId: parsed.templateId })
      return workspace
    },
    { fallbackMessage: 'Could not start the container.' }
  )

export const startContainerWorkspaceAction = async (id: string) =>
  runSafeAction<ContainerWorkspace>(
    async () => {
      const { user, caller } = await authorizeContainerWorkspaces('operate')
      const workspace = await started(
        user,
        client.start(caller, parseActionInput(target, id), user.effectiveQuotas.maxOpenApps)
      )
      recordWorkspaceEvent(user, 'start', workspace)
      return workspace
    },
    { fallbackMessage: 'Could not start the container.' }
  )

export const stopContainerWorkspaceAction = async (id: string) =>
  runSafeAction<ContainerWorkspace>(
    async () => {
      const { user, caller } = await authorizeContainerWorkspaces('operate')
      const workspace = await client.stop(caller, parseActionInput(target, id))
      recordWorkspaceEvent(user, 'stop', workspace)
      return workspace
    },
    { fallbackMessage: 'Could not stop the container.' }
  )

/** Deletes a workspace, and its home folder only when asked. */
export const deleteContainerWorkspaceAction = async (id: string, removal: DeleteContainerWorkspaceInput) =>
  runSafeAction<ContainerWorkspace>(
    async () => {
      const { user, caller } = await authorizeContainerWorkspaces('operate')
      const input = parseActionInput(deleteInput, { id, removal })
      const workspace = await client.delete(caller, input.id, input.removal)
      recordWorkspaceEvent(user, 'delete', workspace, input.removal)
      return workspace
    },
    { fallbackMessage: 'Could not delete the container.' }
  )
