import { workspaceStreamSchema, type CreateWorkspaceStream } from '@rebroid/core/contracts/container-workspace-streams'
import {
  containerWorkspaceSchema,
  containerWorkspacesSchema,
  workspaceCatalogSchema,
  workspaceServersSchema,
  workspaceTemplateSchema,
  workspaceTemplatesSchema
} from '@rebroid/core/contracts/container-workspaces'
import { screenPreviewSchema } from '@rebroid/core/contracts/shared-answers'
import { workspaceRegistriesSchema, workspaceRegistrySchema } from '@rebroid/core/contracts/workspace-registries'
import { runtimeQuotaHeaderValues } from '@rebroid/core/machines/runtime-quota'
import 'server-only'
import { encodePathSegment } from '../path-segment'
import { emptyRequest, jsonRequest, requestVoid } from '../request'
import { containerWorkspaceCallerHeaders, type ContainerWorkspaceCaller } from './caller'
import type {
  CreateContainerWorkspaceInput,
  DeleteContainerWorkspaceInput,
  SaveWorkspaceRegistryInput,
  SaveWorkspaceTemplateInput,
  SetWorkspaceColorInput,
  SetWorkspaceIdleLimitInput,
  StartContainerWorkspaceInput
} from '@/shared/contracts/container-workspaces'

const root = '/container-workspaces'
const workspacePath = (id: string) => `${root}/${encodePathSegment(id)}`
const registryPath = (id: string) => `${root}/registries/${encodePathSegment(id)}`
const templatePath = (id: string) => `${root}/templates/${encodePathSegment(id)}`

const registryTimeoutMs = 20_000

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

  /** The templates the account may start, or all of them for an administrator. */
  listTemplates(caller: ContainerWorkspaceCaller) {
    return emptyRequest(`${root}/templates`, workspaceTemplatesSchema, {
      headers: containerWorkspaceCallerHeaders(caller)
    })
  },

  getTemplate(caller: ContainerWorkspaceCaller, id: string) {
    return emptyRequest(templatePath(id), workspaceTemplateSchema, { headers: containerWorkspaceCallerHeaders(caller) })
  },

  /** Where a template can put its containers. An agent has five seconds to say how its server is. */
  listServers(caller: ContainerWorkspaceCaller) {
    return emptyRequest(`${root}/templates/servers`, workspaceServersSchema, {
      headers: containerWorkspaceCallerHeaders(caller)
    })
  },

  createTemplate(caller: ContainerWorkspaceCaller, input: SaveWorkspaceTemplateInput) {
    return jsonRequest(`${root}/templates`, 'POST', input, workspaceTemplateSchema, {
      headers: containerWorkspaceCallerHeaders(caller)
    })
  },

  updateTemplate(caller: ContainerWorkspaceCaller, id: string, input: SaveWorkspaceTemplateInput) {
    return jsonRequest(templatePath(id), 'PUT', input, workspaceTemplateSchema, {
      headers: containerWorkspaceCallerHeaders(caller)
    })
  },

  deleteTemplate(caller: ContainerWorkspaceCaller, id: string) {
    return requestVoid(templatePath(id), { method: 'DELETE', headers: containerWorkspaceCallerHeaders(caller) })
  },

  listRegistries(caller: ContainerWorkspaceCaller) {
    return emptyRequest(`${root}/registries`, workspaceRegistriesSchema, {
      headers: containerWorkspaceCallerHeaders(caller)
    })
  },

  /** Answers when the file behind the link was read, which can take 15 seconds. */
  addRegistry(caller: ContainerWorkspaceCaller, input: SaveWorkspaceRegistryInput) {
    return jsonRequest(`${root}/registries`, 'POST', input, workspaceRegistrySchema, {
      headers: containerWorkspaceCallerHeaders(caller),
      timeoutMs: registryTimeoutMs
    })
  },

  updateRegistry(caller: ContainerWorkspaceCaller, id: string, input: SaveWorkspaceRegistryInput) {
    return jsonRequest(registryPath(id), 'PUT', input, workspaceRegistrySchema, {
      headers: containerWorkspaceCallerHeaders(caller),
      timeoutMs: registryTimeoutMs
    })
  },

  deleteRegistry(caller: ContainerWorkspaceCaller, id: string) {
    return requestVoid(registryPath(id), { method: 'DELETE', headers: containerWorkspaceCallerHeaders(caller) })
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

  start(
    caller: ContainerWorkspaceCaller,
    id: string,
    input: StartContainerWorkspaceInput,
    maxOpenMachines: number | null
  ) {
    return jsonRequest(`${workspacePath(id)}/start`, 'POST', input, containerWorkspaceSchema, {
      headers: startHeaders(caller, maxOpenMachines)
    })
  },

  stop(caller: ContainerWorkspaceCaller, id: string) {
    return emptyRequest(`${workspacePath(id)}/stop`, containerWorkspaceSchema, {
      method: 'POST',
      headers: containerWorkspaceCallerHeaders(caller)
    })
  },

  /** Deletes the saved home folder of a stopped workspace, and answers when it is gone. */
  resetHome(caller: ContainerWorkspaceCaller, id: string) {
    return emptyRequest(`${workspacePath(id)}/reset-home`, containerWorkspaceSchema, {
      method: 'POST',
      headers: containerWorkspaceCallerHeaders(caller)
    })
  },

  setIdleLimit(caller: ContainerWorkspaceCaller, id: string, input: SetWorkspaceIdleLimitInput) {
    return jsonRequest(`${workspacePath(id)}/idle-limit`, 'PUT', input, containerWorkspaceSchema, {
      headers: containerWorkspaceCallerHeaders(caller)
    })
  },

  setColor(caller: ContainerWorkspaceCaller, id: string, input: SetWorkspaceColorInput) {
    return jsonRequest(`${workspacePath(id)}/color`, 'PUT', input, containerWorkspaceSchema, {
      headers: containerWorkspaceCallerHeaders(caller)
    })
  },

  delete(caller: ContainerWorkspaceCaller, id: string, input: DeleteContainerWorkspaceInput) {
    return jsonRequest(`${workspacePath(id)}/delete`, 'POST', input, containerWorkspaceSchema, {
      headers: containerWorkspaceCallerHeaders(caller)
    })
  },

  /** A small picture of the screen. It does not count as watching it. */
  screenshot(caller: ContainerWorkspaceCaller, id: string, signal?: AbortSignal) {
    return emptyRequest(`${workspacePath(id)}/screenshot`, screenPreviewSchema, {
      headers: containerWorkspaceCallerHeaders(caller),
      signal
    })
  },

  /** A ticket that opens one stream, once. */
  createStream(caller: ContainerWorkspaceCaller, id: string, input: CreateWorkspaceStream) {
    return jsonRequest(`${workspacePath(id)}/streams`, 'POST', input, workspaceStreamSchema, {
      headers: containerWorkspaceCallerHeaders(caller)
    })
  }
}
