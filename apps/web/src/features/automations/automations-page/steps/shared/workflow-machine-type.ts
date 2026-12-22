import { createContext, useContext, useMemo } from 'react'
import { worksOnType, type WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import type { AutomationCommand } from '@/shared/contracts/automation'

/** The type of machine of the edited workflow, or null outside a workflow. */
export const WorkflowMachineTypeContext = createContext<WorkflowMachineType | null>(null)

/** The steps that work on the workflow's type of machine. */
export const useOfferedCommands = (commands: readonly AutomationCommand[]) => {
  const type = useContext(WorkflowMachineTypeContext)
  return useMemo(() => commands.filter(({ needs }) => type === null || worksOnType(type, needs)), [commands, type])
}
