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
  DeleteContainerWorkspaceInput,
  SetWorkspaceColorInput,
  SetWorkspaceIdleLimitInput,
  StartContainerWorkspaceInput
} from '@/shared/contracts/container-workspaces'

const target = z.uuid()
/** A start that names to administrators what of the template does not fit the deployment. */
const started = (user: Pick<PublicUser, 'isPlatformAdmin'>, start: Promise<ContainerWorkspace>) =>
  start.catch((error: unknown) => {
    throw startError(error, user.isPlatformAdmin)
  })

const startInput = z.strictObject({ id: target, start: startContainerWorkspaceSchema })
const idleLimitInput = z.strictObject({ id: target, limit: setWorkspaceIdleLimitSchema })
const colorInput = z.strictObject({ id: target, change: setWorkspaceColorSchema })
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

/** Starts a workspace, with its saved files unless `clean` leaves them out this once. */
export const startContainerWorkspaceAction = async (
  id: string,
  start: StartContainerWorkspaceInput = { clean: false }
) =>
  runSafeAction<ContainerWorkspace>(
    async () => {
      const { user, caller } = await authorizeContainerWorkspaces('operate')
      const input = parseActionInput(startInput, { id, start })
      const workspace = await started(
        user,
        client.start(caller, input.id, input.start, user.effectiveQuotas.maxOpenApps)
      )
      recordWorkspaceEvent(user, 'start', workspace, input.start.clean ? { clean: true } : undefined)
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

export const startContainerWorkspacesAction = async (ids: string[]) =>
  runBulk(ids, id => startContainerWorkspaceAction(id))

export const stopContainerWorkspacesAction = async (ids: string[]) => runBulk(ids, stopContainerWorkspaceAction)

/** Deletes the saved files of a stopped workspace. */
export const resetContainerWorkspaceHomeAction = async (id: string) =>
  runSafeAction<ContainerWorkspace>(
    async () => {
      const { user, caller } = await authorizeContainerWorkspaces('operate')
      const workspace = await client.resetHome(caller, parseActionInput(target, id))
      recordWorkspaceEvent(user, 'reset_home', workspace)
      return workspace
    },
    { fallbackMessage: 'Could not delete the saved files.' }
  )

/** Sets when a workspace stops because nobody watches it. */
export const setContainerWorkspaceIdleLimitAction = async (id: string, limit: SetWorkspaceIdleLimitInput) =>
  runSafeAction<ContainerWorkspace>(
    async () => {
      const { user, caller } = await authorizeContainerWorkspaces('changeIdleLimit')
      const input = parseActionInput(idleLimitInput, { id, limit })
      const workspace = await client.setIdleLimit(caller, input.id, input.limit)
      recordWorkspaceEvent(user, 'set_idle_limit', workspace, input.limit)
      return workspace
    },
    { fallbackMessage: 'Could not save when the container stops.' }
  )

/** Sets the colour of the container's icon, or gives it back to the first letter of the name. */
export const setContainerWorkspaceColorAction = async (id: string, change: SetWorkspaceColorInput) =>
  runSafeAction<ContainerWorkspace>(
    async () => {
      const { user, caller } = await authorizeContainerWorkspaces('operate')
      const input = parseActionInput(colorInput, { id, change })
      const workspace = await client.setColor(caller, input.id, input.change)
      recordWorkspaceEvent(user, 'set_color', workspace, input.change)
      return workspace
    },
    { fallbackMessage: 'Could not save the color.' }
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

/** Deletes several workspaces, each with its own choice about its home folder. */
export const deleteContainerWorkspacesAction = async (
  targets: { id: string; removal: DeleteContainerWorkspaceInput }[]
) => runBulk(targets, ({ id, removal }) => deleteContainerWorkspaceAction(id, removal))
