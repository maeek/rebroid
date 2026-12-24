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
import type {
  ContainerWorkspace,
  CreateContainerWorkspaceInput,
  DeleteContainerWorkspaceInput
} from '@/shared/contracts/container-workspaces'

const target = z.uuid()
const deleteInput = z.strictObject({ id: target, removal: deleteContainerWorkspaceSchema })

/** Creates a workspace the account owns and, unless asked not to, starts it. */
export const createContainerWorkspaceAction = async (input: CreateContainerWorkspaceInput) =>
  runSafeAction<ContainerWorkspace>(
    async () => {
      const { user, caller } = await authorizeContainerWorkspaces('create')
      const parsed = parseActionInput(createContainerWorkspaceSchema, input)
      const workspace = await client.create(caller, parsed, user.effectiveQuotas.maxOpenApps)
      recordWorkspaceEvent(user, 'create', workspace, { imageId: parsed.imageId })
      return workspace
    },
    { fallbackMessage: 'Could not create the container.' }
  )

export const startContainerWorkspaceAction = async (id: string) =>
  runSafeAction<ContainerWorkspace>(
    async () => {
      const { user, caller } = await authorizeContainerWorkspaces('operate')
      const workspace = await client.start(caller, parseActionInput(target, id), user.effectiveQuotas.maxOpenApps)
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
