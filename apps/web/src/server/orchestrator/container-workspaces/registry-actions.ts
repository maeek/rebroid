'use server'

import { saveWorkspaceRegistrySchema } from '@rebroid/core/contracts/workspace-registries'
import { z } from 'zod'
import { runBulk } from '@/server/actions/run-bulk'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { PublicActionError } from '@/server/errors/public-action-error'
import { recordRegistryEvent } from './audit'
import { authorizeWorkspaceTemplates } from './caller'
import { containerWorkspacesClient as client } from './client'
import { registrySaveError } from './template-errors'
import type { WorkspaceRegistry } from '@/shared/contracts/container-workspaces'

const target = z.string().min(1).max(64)

/** Adds a registry, or reads the one with this id again from the link. */
export const saveWorkspaceRegistryAction = async (id: string | null, url: string) =>
  runSafeAction<WorkspaceRegistry>(
    async () => {
      const { user, caller } = await authorizeWorkspaceTemplates()
      const input = parseActionInput(saveWorkspaceRegistrySchema, { url })
      const registryId = id === null ? null : parseActionInput(target, id)
      const saved = await (
        registryId === null ? client.addRegistry(caller, input) : client.updateRegistry(caller, registryId, input)
      ).catch((error: unknown) => {
        throw registrySaveError(error)
      })
      recordRegistryEvent(user, registryId === null ? 'create' : 'update', saved)
      return saved
    },
    { fallbackMessage: 'Could not save the registry.' }
  )

/** Removes a registry. Workspaces that use its images stay, and nothing starts from them. */
export const deleteWorkspaceRegistryAction = async (id: string) =>
  runSafeAction(
    async () => {
      const { user, caller } = await authorizeWorkspaceTemplates()
      const registryId = parseActionInput(target, id)
      const registry = (await client.listRegistries(caller)).registries.find(candidate => candidate.id === registryId)
      if (!registry)
        throw new PublicActionError('The registry no longer exists.', {
          code: 'not_found',
          status: 404,
          messageKey: 'errors.not_found'
        })
      await client.deleteRegistry(caller, registryId)
      recordRegistryEvent(user, 'delete', registry)
    },
    { fallbackMessage: 'Could not remove the registry.' }
  )

/** Reads each registry again from its link. */
export const refreshWorkspaceRegistriesAction = async (registries: Pick<WorkspaceRegistry, 'id' | 'url'>[]) =>
  runBulk(registries, ({ id, url }) => saveWorkspaceRegistryAction(id, url))

export const deleteWorkspaceRegistriesAction = async (ids: string[]) => runBulk(ids, deleteWorkspaceRegistryAction)
