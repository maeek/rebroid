import {
  creationOptionsSchema,
  machineImportPlanSchema,
  machineTemplateListSchema,
  machineTemplateSchema,
  machineXmlPreviewSchema,
  removalPlanSchema
} from '@rebroid/core/virtual-machines/provisioning'
import 'server-only'
import { emptyRequest, jsonRequest } from '../request'
import { scoped, type VirtualMachineCaller } from './caller'
import { hostPath, machinePath, templatePath } from './paths'
import type { VirtualMachineRecipe } from '@/shared/contracts/virtual-machines'

/** Planning an import looks every disk, network and device of the file up on the host. */
const importPlanTimeoutMs = 60_000

/** What creating, templating and deleting machines reads from the orchestrator first. */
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

  /** What a domain XML becomes on a host; for administrators. Nothing changes. */
  planImport(caller: VirtualMachineCaller, hostId: string, xml: string, signal?: AbortSignal) {
    return jsonRequest(`${hostPath(hostId)}/machines/import/plan`, 'POST', { xml }, machineImportPlanSchema, {
      ...scoped(caller, signal),
      timeoutMs: importPlanTimeoutMs
    })
  },

  listTemplates(caller: VirtualMachineCaller, signal?: AbortSignal) {
    return emptyRequest('/virtual-machines/templates', machineTemplateListSchema, scoped(caller, signal))
  },

  getTemplate(caller: VirtualMachineCaller, id: string, signal?: AbortSignal) {
    return emptyRequest(templatePath(id), machineTemplateSchema, scoped(caller, signal))
  },

  getRemovalPlan(caller: VirtualMachineCaller, hostId: string, uuid: string, signal?: AbortSignal) {
    return emptyRequest(`${machinePath(hostId, uuid)}/removal`, removalPlanSchema, scoped(caller, signal))
  }
}
