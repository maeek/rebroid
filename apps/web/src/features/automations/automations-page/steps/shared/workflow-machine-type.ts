import { createContext, useCallback, useContext, useMemo } from 'react'
import { machineTypeTargets, worksOnType, type WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import { offersAll, type WorkflowTargetKind } from '@rebroid/core/automation/target-capabilities'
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

/** The translations of what steps do differently on a kind of target. The steps themselves say it in English. */
const ownDescriptions: Partial<Record<WorkflowTargetKind, CatalogKind>> = {
  container: 'containerActionDescription',
  'virtual-machine': 'virtualMachineActionDescription',
  'container-workspace': 'containerWorkspaceActionDescription'
}

/** What a step does on the workflow's type of machine, in the active language. */
export const useStepText = () => {
  const type = useContext(WorkflowMachineTypeContext)
  const label = useCatalogLabel()
  return useCallback(
    ({ uses, description, on }: Pick<AutomationCommand, 'uses' | 'description' | 'on'>) => {
      const kind = type && machineTypeTargets[type]
      const own = kind && on?.[kind]?.description
      if (!own) return label('actionDescription', uses, description || '')
      const translations = ownDescriptions[kind]
      return translations ? label(translations, uses, own) : own
    },
    [label, type]
  )
}

/** What a step does, and that it needs a virtual device where a connected one cannot run it. */
export const useStepDescription = () => {
  const type = useContext(WorkflowMachineTypeContext)
  const describe = useStepText()
  const t = useTranslations('automationSteps.library')
  return useCallback(
    (command: AutomationCommand) => {
      const text = describe(command)
      if (type !== 'android' || offersAll('external-device', command.needs)) return text
      return `${text} ${t('virtualDevicesOnly')}`.trim()
    },
    [describe, t, type]
  )
}
