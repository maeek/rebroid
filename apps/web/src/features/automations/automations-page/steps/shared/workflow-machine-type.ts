import { createContext, useCallback, useContext, useMemo } from 'react'
import { worksOnType, type WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import { useCatalogLabel, type CatalogKind } from '@/i18n/catalog'
import type { AutomationCommand } from '@/shared/contracts/automation'

/** The type of machine of the edited workflow, or null outside a workflow. */
export const WorkflowMachineTypeContext = createContext<WorkflowMachineType | null>(null)

/** The steps that work on the workflow's type of machine. */
export const useOfferedCommands = (commands: readonly AutomationCommand[]) => {
  const type = useContext(WorkflowMachineTypeContext)
  return useMemo(() => commands.filter(({ needs }) => type === null || worksOnType(type, needs)), [commands, type])
}

/** Catalog labels for the workflow's type of machine: the steps that switch a machine do something else to a container. */
export const useStepCatalogLabel = () => {
  const type = useContext(WorkflowMachineTypeContext)
  const label = useCatalogLabel()
  return useCallback(
    (kind: CatalogKind, id: string, fallback: string) => {
      const general = label(kind, id, fallback)
      if (kind !== 'actionDescription' || type !== 'docker') return general
      return label('containerActionDescription', id, general)
    },
    [label, type]
  )
}
