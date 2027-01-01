import 'server-only'
import { readAccessRules } from '@/server/persistence/access-rules-repository'
import { beyondLimits } from '@/shared/model/settings/run-rules'
import { starterIds, starterNeeds } from './workflow-starters'
import type { OfferedStarter } from './starter-tiles'
import type { WorkflowCommand } from '@/shared/contracts/workflow-steps'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

/** The common jobs that the account could run, with those that no schedule may do at the moment. */
export const offeredStarters = (
  commands: readonly WorkflowCommand[],
  types: readonly WorkflowMachineType[]
): OfferedStarter[] => {
  const limits = readAccessRules()
  return starterIds.flatMap(id => {
    const { uses, rule, machineType } = starterNeeds[id]
    const command = commands.find(candidate => candidate.uses === uses)
    if (!command || command.unavailable || (machineType && !types.includes(machineType))) return []
    return [{ id, ...(beyondLimits(limits, 'schedule', [rule]) && { notScheduled: true as const }) }]
  })
}
