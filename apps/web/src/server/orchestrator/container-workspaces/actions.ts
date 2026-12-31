'use server'

import {
  createContainerWorkspaceSchema,
  deleteContainerWorkspaceSchema,
  setWorkspaceColorSchema,
  setWorkspaceIdleLimitSchema,
  startContainerWorkspaceSchema
} from '@rebroid/core/contracts/container-workspaces'
import { z } from 'zod'
import { runBulk } from '@/server/actions/run-bulk'
import { serverAction } from '@/server/actions/server-action'
import { recordWorkspaceEvent } from './audit'
import { authorizeContainerWorkspaces } from './caller'
import { containerWorkspacesClient as client } from './client'
import { startError } from './template-errors'
import type { PublicUser } from '@/shared/contracts/auth-user'
import type { ContainerWorkspace, DeleteContainerWorkspaceInput } from '@/shared/contracts/container-workspaces'

const workspaceId = z.uuid()

/** A start that names to administrators what of the template does not fit the deployment. */
const started = (user: Pick<PublicUser, 'isPlatformAdmin'>, start: Promise<ContainerWorkspace>) =>
  start.catch((error: unknown) => {
    throw startError(error, user.isPlatformAdmin)
  })

/** Makes a workspace of the account's own from a template, and starts it. */
export const createContainerWorkspaceAction = serverAction({
  access: () => authorizeContainerWorkspaces('create'),
  input: createContainerWorkspaceSchema,
  failure: 'Could not start the container.',
  run: async (input, { user, caller }) => {
    const workspace = await started(user, client.create(caller, input, user.effectiveQuotas.maxOpenApps))
    recordWorkspaceEvent(user, 'create', workspace, { templateId: input.templateId })
    return workspace
  }
})

/** Starts a workspace, with its saved files unless `clean` leaves them out this once. */
export const startContainerWorkspaceAction = serverAction({
  access: () => authorizeContainerWorkspaces('operate'),
  input: z.strictObject({ id: workspaceId, start: startContainerWorkspaceSchema.default({ clean: false }) }),
  failure: 'Could not start the container.',
  run: async ({ id, start }, { user, caller }) => {
    const workspace = await started(user, client.start(caller, id, start, user.effectiveQuotas.maxOpenApps))
    recordWorkspaceEvent(user, 'start', workspace, start.clean ? { clean: true } : undefined)
    return workspace
  }
})

export const stopContainerWorkspaceAction = serverAction({
  access: () => authorizeContainerWorkspaces('operate'),
  input: workspaceId,
  failure: 'Could not stop the container.',
  run: async (id, { user, caller }) => {
    const workspace = await client.stop(caller, id)
    recordWorkspaceEvent(user, 'stop', workspace)
    return workspace
  }
})

export const startContainerWorkspacesAction = async (ids: string[]) =>
  runBulk(ids, id => startContainerWorkspaceAction({ id }))

export const stopContainerWorkspacesAction = async (ids: string[]) => runBulk(ids, stopContainerWorkspaceAction)

/** Deletes the saved files of a stopped workspace. */
export const resetContainerWorkspaceHomeAction = serverAction({
  access: () => authorizeContainerWorkspaces('operate'),
  input: workspaceId,
  failure: 'Could not delete the saved files.',
  run: async (id, { user, caller }) => {
    const workspace = await client.resetHome(caller, id)
    recordWorkspaceEvent(user, 'reset_home', workspace)
    return workspace
  }
})

/** Sets when a workspace stops because nobody watches it. */
export const setContainerWorkspaceIdleLimitAction = serverAction({
  access: () => authorizeContainerWorkspaces('changeIdleLimit'),
  input: z.strictObject({ id: workspaceId, limit: setWorkspaceIdleLimitSchema }),
  failure: 'Could not save when the container stops.',
  run: async ({ id, limit }, { user, caller }) => {
    const workspace = await client.setIdleLimit(caller, id, limit)
    recordWorkspaceEvent(user, 'set_idle_limit', workspace, limit)
    return workspace
  }
})

/** Sets the colour of the container's icon, or gives it back to the first letter of the name. */
export const setContainerWorkspaceColorAction = serverAction({
  access: () => authorizeContainerWorkspaces('operate'),
  input: z.strictObject({ id: workspaceId, change: setWorkspaceColorSchema }),
  failure: 'Could not save the color.',
  run: async ({ id, change }, { user, caller }) => {
    const workspace = await client.setColor(caller, id, change)
    recordWorkspaceEvent(user, 'set_color', workspace, change)
    return workspace
  }
})

/** Deletes a workspace, and its home folder only when asked. */
export const deleteContainerWorkspaceAction = serverAction({
  access: () => authorizeContainerWorkspaces('operate'),
  input: z.strictObject({ id: workspaceId, removal: deleteContainerWorkspaceSchema }),
  failure: 'Could not delete the container.',
  run: async ({ id, removal }, { user, caller }) => {
    const workspace = await client.delete(caller, id, removal)
    recordWorkspaceEvent(user, 'delete', workspace, removal)
    return workspace
  }
})

/** Deletes several workspaces, each with its own choice about its home folder. */
export const deleteContainerWorkspacesAction = async (
  targets: { id: string; removal: DeleteContainerWorkspaceInput }[]
) => runBulk(targets, deleteContainerWorkspaceAction)
