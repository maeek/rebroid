import 'server-only'
import { shortcutUser } from '@/server/shortcuts/access'
import { shortcutOptionsFor } from '@/server/shortcuts/queries'
import { workflowMachineType } from '@/shared/model/workflows/workflow-machine'
import { readHostedMachines } from './workflow-device-options'
import type { WorkflowRunTargets } from '@/shared/contracts/automation'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

/** What the machines are for: a type, or a saved workflow with its type. */
type RunTargetsQuery = {
  type?: WorkflowMachineType
  workflowId?: string
  /** Waits for containers as long as the engine may take. */
  patient?: boolean
}

/** What the picker of a manual or a test run, or of a shortcut, offers. Containers are left out where the type is known to be another. */
export const readWorkflowRunTargets = async ({
  type,
  workflowId,
  patient = true
}: RunTargetsQuery = {}): Promise<WorkflowRunTargets> => {
  const user = await shortcutUser()
  const options = shortcutOptionsFor(user, 'all')
  const typeOfSaved = async () => {
    const workflow = (await options).workflows.find(({ id }) => id === workflowId)
    return workflow && workflowMachineType(workflow)
  }
  const readHosted = async () => {
    const wanted = type ?? (workflowId ? await typeOfSaved() : undefined)
    // A silent engine holds up its list, which only workflows for containers have to wait for.
    return readHostedMachines(user, { patient, containers: wanted === undefined || wanted === 'docker' })
  }
  const [{ workflows, targets }, { choices, missing }] = await Promise.all([options, readHosted()])
  return { workflows, targets: [...targets, ...choices], missing }
}
