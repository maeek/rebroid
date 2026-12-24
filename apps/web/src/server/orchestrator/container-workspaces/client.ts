import { workspaceStreamSchema, type CreateWorkspaceStream } from '@rebroid/core/contracts/container-workspace-streams'
import {
  containerWorkspaceSchema,
  containerWorkspacesSchema,
  workspaceCatalogSchema
} from '@rebroid/core/contracts/container-workspaces'
import { runtimeQuotaHeaderValues } from '@rebroid/core/machines/runtime-quota'
import 'server-only'
import { encodePathSegment } from '../path-segment'
import { emptyRequest, jsonRequest } from '../request'
import { containerWorkspaceCallerHeaders, type ContainerWorkspaceCaller } from './caller'
import type {
  CreateContainerWorkspaceInput,
  DeleteContainerWorkspaceInput
} from '@/shared/contracts/container-workspaces'

const root = '/container-workspaces'
const workspacePath = (id: string) => `${root}/${encodePathSegment(id)}`

/** Creating and starting pass on the account's open-machine limit. */
const startHeaders = (caller: ContainerWorkspaceCaller, maxOpenMachines: number | null) => ({
  ...containerWorkspaceCallerHeaders(caller),
  ...runtimeQuotaHeaderValues({ maxOpenApps: maxOpenMachines })
})

/** Container workspaces, through the orchestrator. A change is answered before it is done; live events tell the rest. */
export const containerWorkspacesClient = {
  list(caller: ContainerWorkspaceCaller) {
    return emptyRequest(root, containerWorkspacesSchema, { headers: containerWorkspaceCallerHeaders(caller) })
  },

  getCatalog(caller: ContainerWorkspaceCaller) {
    return emptyRequest(`${root}/catalog`, workspaceCatalogSchema, { headers: containerWorkspaceCallerHeaders(caller) })
  },

  get(caller: ContainerWorkspaceCaller, id: string) {
    return emptyRequest(workspacePath(id), containerWorkspaceSchema, {
      headers: containerWorkspaceCallerHeaders(caller)
    })
  },

  create(caller: ContainerWorkspaceCaller, input: CreateContainerWorkspaceInput, maxOpenMachines: number | null) {
    return jsonRequest(root, 'POST', input, containerWorkspaceSchema, {
      headers: startHeaders(caller, maxOpenMachines)
    })
  },

  start(caller: ContainerWorkspaceCaller, id: string, maxOpenMachines: number | null) {
    return emptyRequest(`${workspacePath(id)}/start`, containerWorkspaceSchema, {
      method: 'POST',
      headers: startHeaders(caller, maxOpenMachines)
    })
  },

  stop(caller: ContainerWorkspaceCaller, id: string) {
    return emptyRequest(`${workspacePath(id)}/stop`, containerWorkspaceSchema, {
      method: 'POST',
      headers: containerWorkspaceCallerHeaders(caller)
    })
  },

  delete(caller: ContainerWorkspaceCaller, id: string, input: DeleteContainerWorkspaceInput) {
    return jsonRequest(`${workspacePath(id)}/delete`, 'POST', input, containerWorkspaceSchema, {
      headers: containerWorkspaceCallerHeaders(caller)
    })
  },

  /** A ticket that opens one stream, once. */
  createStream(caller: ContainerWorkspaceCaller, id: string, input: CreateWorkspaceStream) {
    return jsonRequest(`${workspacePath(id)}/streams`, 'POST', input, workspaceStreamSchema, {
      headers: containerWorkspaceCallerHeaders(caller)
    })
  }
}
