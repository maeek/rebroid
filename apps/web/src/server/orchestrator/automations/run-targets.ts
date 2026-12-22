import 'server-only'
import { shortcutUser } from '@/server/shortcuts/access'
import { shortcutOptionsFor } from '@/server/shortcuts/queries'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import { readVisibleVirtualMachines } from './workflow-device-options'
import type { WorkflowRunMachine, WorkflowRunTargets } from '@/shared/contracts/automation'

type RunUser = Awaited<ReturnType<typeof shortcutUser>>

/** The virtual machines of the account and, for an administrator, those that nobody owns yet, last. */
const runVirtualMachines = (
  user: RunUser,
  { hosts, machines }: NonNullable<Awaited<ReturnType<typeof readVisibleVirtualMachines>>>
): WorkflowRunMachine[] => {
  const hostNames = new Map(hosts.map(host => [host.hostId, host.name]))
  const offer = (unowned: boolean) =>
    machines
      .filter(({ ownerUserId }) => ownerUserId === (unowned ? null : user.ownerUserId))
      .map(machine => ({
        kind: 'virtual-machine' as const,
        hostId: machine.hostId,
        id: machine.uuid,
        name: virtualMachineName(machine),
        icon: machine.icon ?? machine.osIcon,
        description: hostNames.get(machine.hostId) ?? machine.hostId,
        ...(unowned && { unowned })
      }))
  return [...offer(false), ...(user.isPlatformAdmin ? offer(true) : [])]
}

/** What the picker of a manual or a test run offers. Schedules, webhooks and shortcuts offer devices only. */
export const readWorkflowRunTargets = async (): Promise<WorkflowRunTargets> => {
  const user = await shortcutUser()
  const [{ workflows, targets }, virtualMachines] = await Promise.all([
    shortcutOptionsFor(user, 'all'),
    readVisibleVirtualMachines(user)
  ])
  if (!virtualMachines) return { workflows, targets, virtualMachinesUnavailable: true }
  return { workflows, targets: [...targets, ...runVirtualMachines(user, virtualMachines)] }
}
