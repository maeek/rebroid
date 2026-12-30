import { runtimeQuotaHeaderValues } from '@rebroid/core/machines/runtime-quota'
import {
  createMachineResponseSchema,
  creationOptionsSchema,
  deleteMachineResponseSchema,
  machineImportPlanSchema,
  machineTemplateListSchema,
  machineTemplateSchema,
  machineXmlPreviewSchema,
  removalPlanSchema
} from '@rebroid/core/virtual-machines/provisioning'
import 'server-only'
import { encodePathSegment } from '../path-segment'
import { emptyRequest, jsonRequest, requestVoid } from '../request'
import { scoped, virtualMachineCallerHeaders, type VirtualMachineCaller } from './caller'
import { hostPath, machinePath } from './paths'
import type {
  VirtualMachineCreateFromTemplateInput,
  VirtualMachineCreateInput,
  VirtualMachineDeleteInput,
  VirtualMachineImportInput,
  VirtualMachineRecipe,
  VirtualMachineTemplateInput
} from '@/shared/contracts/virtual-machines'

const templatePath = (id: string) => `/virtual-machines/templates/${encodePathSegment(id)}`

/** Creating a machine copies or creates its disk on the host first, so it may take longer than other changes. */
const createTimeoutMs = 10 * 60_000

/** Planning an import looks every disk, network and device of the file up on the host. */
const importPlanTimeoutMs = 60_000

/** Creating, templating and deleting machines, through the orchestrator. */
export const machineProvisioningClient = {
  /** What a host offers a new machine; for administrators. */
  getCreationOptions(caller: VirtualMachineCaller, hostId: string, signal?: AbortSignal) {
    return emptyRequest(`${hostPath(hostId)}/creation-options`, creationOptionsSchema, scoped(caller, signal))
  },

  previewXml(caller: VirtualMachineCaller, hostId: string, name: string, recipe: VirtualMachineRecipe) {
    return jsonRequest(
      `${hostPath(hostId)}/machines/preview`,
      'POST',
      { name, recipe },
      machineXmlPreviewSchema,
      scoped(caller)
    )
  },

  /** A machine from a recipe; for administrators. Starting it passes the open-machine limit. */
  createMachine(
    caller: VirtualMachineCaller,
    hostId: string,
    input: VirtualMachineCreateInput,
    maxOpenMachines: number | null
  ) {
    return jsonRequest(`${hostPath(hostId)}/machines`, 'POST', input, createMachineResponseSchema, {
      headers: {
        ...virtualMachineCallerHeaders(caller),
        ...runtimeQuotaHeaderValues({ maxOpenApps: maxOpenMachines })
      },
      timeoutMs: createTimeoutMs
    })
  },

  /** What a domain XML becomes on a host; for administrators. Nothing changes. */
  planImport(caller: VirtualMachineCaller, hostId: string, xml: string, signal?: AbortSignal) {
    return jsonRequest(`${hostPath(hostId)}/machines/import/plan`, 'POST', { xml }, machineImportPlanSchema, {
      ...scoped(caller, signal),
      timeoutMs: importPlanTimeoutMs
    })
  },

  /** A machine from a domain XML; for administrators. Starting it passes the open-machine limit. */
  importMachine(
    caller: VirtualMachineCaller,
    hostId: string,
    input: VirtualMachineImportInput,
    maxOpenMachines: number | null
  ) {
    return jsonRequest(`${hostPath(hostId)}/machines/import`, 'POST', input, createMachineResponseSchema, {
      headers: {
        ...virtualMachineCallerHeaders(caller),
        ...runtimeQuotaHeaderValues({ maxOpenApps: maxOpenMachines })
      },
      timeoutMs: createTimeoutMs
    })
  },

  /** A machine from a template, owned by the caller. 409 `template_limit_reached` past the template's limit. */
  createFromTemplate(
    caller: VirtualMachineCaller,
    templateId: string,
    input: VirtualMachineCreateFromTemplateInput,
    maxOpenMachines: number | null
  ) {
    return jsonRequest(`${templatePath(templateId)}/machines`, 'POST', input, createMachineResponseSchema, {
      headers: {
        ...virtualMachineCallerHeaders(caller),
        ...runtimeQuotaHeaderValues({ maxOpenApps: maxOpenMachines })
      },
      timeoutMs: createTimeoutMs
    })
  },

  listTemplates(caller: VirtualMachineCaller, signal?: AbortSignal) {
    return emptyRequest('/virtual-machines/templates', machineTemplateListSchema, scoped(caller, signal))
  },

  getTemplate(caller: VirtualMachineCaller, id: string, signal?: AbortSignal) {
    return emptyRequest(templatePath(id), machineTemplateSchema, scoped(caller, signal))
  },

  createTemplate(caller: VirtualMachineCaller, input: VirtualMachineTemplateInput) {
    return jsonRequest('/virtual-machines/templates', 'POST', input, machineTemplateSchema, scoped(caller))
  },

  updateTemplate(caller: VirtualMachineCaller, id: string, input: VirtualMachineTemplateInput) {
    return jsonRequest(templatePath(id), 'PUT', input, machineTemplateSchema, scoped(caller))
  },

  deleteTemplate(caller: VirtualMachineCaller, id: string) {
    return requestVoid(templatePath(id), { method: 'DELETE', ...scoped(caller) })
  },

  getRemovalPlan(caller: VirtualMachineCaller, hostId: string, uuid: string, signal?: AbortSignal) {
    return emptyRequest(`${machinePath(hostId, uuid)}/removal`, removalPlanSchema, scoped(caller, signal))
  },

  /** Deletes the machine, then the volumes named. Volume failures come back in the result, not as an error. */
  deleteMachine(caller: VirtualMachineCaller, hostId: string, uuid: string, input: VirtualMachineDeleteInput) {
    return jsonRequest(`${machinePath(hostId, uuid)}/delete`, 'POST', input, deleteMachineResponseSchema, {
      ...scoped(caller),
      timeoutMs: createTimeoutMs
    })
  }
}
