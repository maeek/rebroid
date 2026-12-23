import { runtimeQuotaHeaderValues } from '@rebroid/core/android/runtime-quota'
import { createMachineResponseSchema } from '@rebroid/core/virtual-machines/provisioning'
import 'server-only'
import { encodePathSegment } from '../path-segment'
import { emptyRequest, jsonRequest, requestVoid } from '../request'
import { virtualMachineCallerHeaders, type VirtualMachineCaller } from './caller'
import {
  creationOptionsSchema,
  deleteResultSchema,
  machineTemplateListSchema,
  machineTemplateSchema,
  removalPlanSchema,
  xmlPreviewSchema
} from './provisioning-schemas'
import type {
  VirtualMachineCreateFromTemplateInput,
  VirtualMachineCreateInput,
  VirtualMachineDeleteInput,
  VirtualMachineRecipe,
  VirtualMachineTemplateInput
} from '@/shared/contracts/virtual-machines'

const hostPath = (hostId: string) => `/virtual-machines/hosts/${encodePathSegment(hostId)}`
const machinePath = (hostId: string, uuid: string) => `${hostPath(hostId)}/machines/${encodePathSegment(uuid)}`
const templatePath = (id: string) => `/virtual-machines/templates/${encodePathSegment(id)}`

const headers = (caller: VirtualMachineCaller) => virtualMachineCallerHeaders(caller)

/** Creating a machine copies or creates its disk on the host first, so it may take longer than other changes. */
const createTimeoutMs = 10 * 60_000

/** Creating, templating and deleting machines, through the orchestrator. */
export const machineProvisioningClient = {
  /** What a host offers a new machine; for administrators. */
  getCreationOptions(caller: VirtualMachineCaller, hostId: string, signal?: AbortSignal) {
    return emptyRequest(`${hostPath(hostId)}/creation-options`, creationOptionsSchema, {
      headers: headers(caller),
      signal
    })
  },

  previewXml(caller: VirtualMachineCaller, hostId: string, name: string, recipe: VirtualMachineRecipe) {
    return jsonRequest(`${hostPath(hostId)}/machines/preview`, 'POST', { name, recipe }, xmlPreviewSchema, {
      headers: headers(caller)
    })
  },

  /** A machine from a recipe; for administrators. Starting it passes the open-machine limit. */
  createMachine(
    caller: VirtualMachineCaller,
    hostId: string,
    input: VirtualMachineCreateInput,
    maxOpenMachines: number | null
  ) {
    return jsonRequest(`${hostPath(hostId)}/machines`, 'POST', input, createMachineResponseSchema, {
      headers: { ...headers(caller), ...runtimeQuotaHeaderValues({ maxOpenApps: maxOpenMachines }) },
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
      headers: { ...headers(caller), ...runtimeQuotaHeaderValues({ maxOpenApps: maxOpenMachines }) },
      timeoutMs: createTimeoutMs
    })
  },

  listTemplates(caller: VirtualMachineCaller, signal?: AbortSignal) {
    return emptyRequest('/virtual-machines/templates', machineTemplateListSchema, { headers: headers(caller), signal })
  },

  getTemplate(caller: VirtualMachineCaller, id: string, signal?: AbortSignal) {
    return emptyRequest(templatePath(id), machineTemplateSchema, { headers: headers(caller), signal })
  },

  createTemplate(caller: VirtualMachineCaller, input: VirtualMachineTemplateInput) {
    return jsonRequest('/virtual-machines/templates', 'POST', input, machineTemplateSchema, {
      headers: headers(caller)
    })
  },

  updateTemplate(caller: VirtualMachineCaller, id: string, input: VirtualMachineTemplateInput) {
    return jsonRequest(templatePath(id), 'PUT', input, machineTemplateSchema, { headers: headers(caller) })
  },

  deleteTemplate(caller: VirtualMachineCaller, id: string) {
    return requestVoid(templatePath(id), { method: 'DELETE', headers: headers(caller) })
  },

  getRemovalPlan(caller: VirtualMachineCaller, hostId: string, uuid: string, signal?: AbortSignal) {
    return emptyRequest(`${machinePath(hostId, uuid)}/removal`, removalPlanSchema, { headers: headers(caller), signal })
  },

  /** Deletes the machine, then the volumes named. Volume failures come back in the result, not as an error. */
  deleteMachine(caller: VirtualMachineCaller, hostId: string, uuid: string, input: VirtualMachineDeleteInput) {
    return jsonRequest(`${machinePath(hostId, uuid)}/delete`, 'POST', input, deleteResultSchema, {
      headers: headers(caller),
      timeoutMs: createTimeoutMs
    })
  }
}
