import 'server-only'
import { shortcutUser } from '@/server/shortcuts/access'
import { shortcutOptionsFor } from '@/server/shortcuts/queries'
import { readVisibleVirtualMachines, runnableVirtualMachines } from './workflow-device-options'
import type { WorkflowRunTargets } from '@/shared/contracts/automation'

/** What the picker of a manual or a test run offers. */
export const readWorkflowRunTargets = async (): Promise<WorkflowRunTargets> => {
  const user = await shortcutUser()
  const [{ workflows, targets }, virtualMachines] = await Promise.all([
    shortcutOptionsFor(user, 'all'),
    readVisibleVirtualMachines(user)
  ])
  if (!virtualMachines) return { workflows, targets, virtualMachinesUnavailable: true }
  return { workflows, targets: [...targets, ...runnableVirtualMachines(user, virtualMachines)] }
}
