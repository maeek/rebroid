'use server'

import { saveWorkspaceRegistrySchema } from '@rebroid/core/contracts/workspace-registries'
import { z } from 'zod'
import { runBulk } from '@/server/actions/run-bulk'
import { serverAction } from '@/server/actions/server-action'
import { PublicActionError } from '@/server/errors/public-action-error'
import { recordRegistryEvent } from './audit'
import { authorizeWorkspaceTemplates } from './caller'
import { containerWorkspacesClient as client } from './client'
import { registrySaveError } from './template-errors'
import type { WorkspaceRegistry } from '@/shared/contracts/container-workspaces'

const registryId = z.string().min(1).max(64)

/** Adds a registry, or reads the one with this id again from the link. */
export const saveWorkspaceRegistryAction = serverAction({
  access: authorizeWorkspaceTemplates,
  input: saveWorkspaceRegistrySchema.extend({ id: registryId.nullable() }),
  failure: 'Could not save the registry.',
  run: async ({ id, ...input }, { user, caller }) => {
    const saved = await (
      id === null ? client.addRegistry(caller, input) : client.updateRegistry(caller, id, input)
    ).catch((error: unknown) => {
      throw registrySaveError(error)
    })
    recordRegistryEvent(user, id === null ? 'create' : 'update', saved)
    return saved
  }
})

/** Removes a registry. Workspaces that use its images stay, and nothing starts from them. */
export const deleteWorkspaceRegistryAction = serverAction({
  access: authorizeWorkspaceTemplates,
  input: registryId,
  failure: 'Could not remove the registry.',
  run: async (id, { user, caller }) => {
    const registry = (await client.listRegistries(caller)).registries.find(candidate => candidate.id === id)
    if (!registry)
      throw new PublicActionError('The registry no longer exists.', {
        code: 'not_found',
        status: 404,
        messageKey: 'errors.not_found'
      })
    await client.deleteRegistry(caller, id)
    recordRegistryEvent(user, 'delete', registry)
  }
})

/** Reads each registry again from its link. */
export const refreshWorkspaceRegistriesAction = async (registries: Pick<WorkspaceRegistry, 'id' | 'url'>[]) =>
  runBulk(registries, ({ id, url }) => saveWorkspaceRegistryAction({ id, url }))

export const deleteWorkspaceRegistriesAction = async (ids: string[]) => runBulk(ids, deleteWorkspaceRegistryAction)
