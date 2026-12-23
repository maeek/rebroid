import 'server-only'
import { shortcutUser } from '@/server/shortcuts/access'
import { shortcutOptionsFor } from '@/server/shortcuts/queries'
import { readHostedMachines } from './workflow-device-options'
import type { WorkflowRunTargets } from '@/shared/contracts/automation'

/** What the picker of a manual or a test run offers. */
export const readWorkflowRunTargets = async (): Promise<WorkflowRunTargets> => {
  const user = await shortcutUser()
  const [{ workflows, targets }, { choices, unreadTypes }] = await Promise.all([
    shortcutOptionsFor(user, 'all'),
    readHostedMachines(user, { patient: true })
  ])
  return { workflows, targets: [...targets, ...choices], unreadTypes }
}
