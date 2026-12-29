import { createContext, useCallback, useContext, useMemo } from 'react'
import { worksOnType, type WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import { offersAll } from '@rebroid/core/automation/target-capabilities'
import { useTranslations } from 'next-intl'
import { useCatalogLabel, type CatalogKind } from '@/i18n/catalog'
import type { AutomationCommand } from '@/shared/contracts/automation'

/** The type of machine of the edited workflow, or null outside a workflow. */
export const WorkflowMachineTypeContext = createContext<WorkflowMachineType | null>(null)

/** The steps that work on the workflow's type of machine. */
export const useOfferedCommands = (commands: readonly AutomationCommand[]) => {
  const type = useContext(WorkflowMachineTypeContext)
  return useMemo(() => commands.filter(({ needs }) => type === null || worksOnType(type, needs)), [commands, type])
}

/** Steps that do something else on these types: a container is switched another way, and a tap on a desktop is a click. */
const descriptionsByType: Partial<Record<WorkflowMachineType, CatalogKind>> = {
  docker: 'containerActionDescription',
  'virtual-machine': 'virtualMachineActionDescription',
  'container-workspace': 'containerWorkspaceActionDescription'
}

/** Catalog labels for the workflow's type of machine. */
export const useStepCatalogLabel = () => {
  const type = useContext(WorkflowMachineTypeContext)
  const label = useCatalogLabel()
  return useCallback(
    (kind: CatalogKind, id: string, fallback: string) => {
      const general = label(kind, id, fallback)
      const own = type && descriptionsByType[type]
      return own && kind === 'actionDescription' ? label(own, id, general) : general
    },
    [label, type]
  )
}

/** What a step does, and that it needs a virtual device where a connected one cannot run it. */
export const useStepDescription = () => {
  const type = useContext(WorkflowMachineTypeContext)
  const label = useStepCatalogLabel()
  const t = useTranslations('automationSteps.library')
  return useCallback(
    ({ uses, description, needs }: AutomationCommand) => {
      const text = label('actionDescription', uses, description || '')
      if (type !== 'android' || offersAll('external-device', needs)) return text
      return `${text} ${t('virtualDevicesOnly')}`.trim()
    },
    [label, t, type]
  )
}
