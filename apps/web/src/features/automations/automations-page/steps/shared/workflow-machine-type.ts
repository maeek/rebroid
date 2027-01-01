import { createContext, useCallback, useContext, useMemo } from 'react'
import { machineTypeTargets, worksOnType, type WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import { isManagementStep } from '@rebroid/core/automation/management/action'
import { offersAll, type WorkflowTargetKind } from '@rebroid/core/automation/target-capabilities'
import { workflowRunUses } from '@rebroid/core/automation/workflow-run-step'
import { useTranslations } from 'next-intl'
import { useCatalogLabel, type CatalogKind } from '@/i18n/catalog'
import { useManagementText } from '../../actions/management/management-text'
import type { AutomationCommand } from '@/shared/contracts/automation'

/**
 * The type of machine that a step runs on: that of the workflow, or of the block on machines around it. Null in a
 * workflow without a machine, and undefined outside of a workflow.
 */
export const WorkflowMachineTypeContext = createContext<WorkflowMachineType | null | undefined>(undefined)

/** Whether a step works there. Without a machine, only steps that need none do. */
export const worksThere = (type: WorkflowMachineType | null, needs: AutomationCommand['needs']) =>
  type === null ? needs.length === 0 : worksOnType(type, needs)

/** The steps that work where a step is, or where a new one goes. */
export const useOfferedCommands = <Command extends AutomationCommand>(commands: readonly Command[]) => {
  const type = useContext(WorkflowMachineTypeContext)
  return useMemo(() => commands.filter(({ needs }) => type === undefined || worksThere(type, needs)), [commands, type])
}

/** What the place of a step allows, apart from its type of machine. */
export type StepSurroundings = {
  /** Blocks on machines do not nest. */
  onMachines: boolean
  /** Only the workflow and a block on machines have steps that always run at the end, and each has one such block. */
  takesEnd: boolean
  /** Steps that always run at the end can read how the run went. */
  atEnd: boolean
}

export const StepSurroundingsContext = createContext<StepSurroundings>({
  onMachines: false,
  takesEnd: true,
  atEnd: false
})

/** The blocks that can go where a step goes. */
export const useOfferedBlocks = <Block extends string>(blocks: readonly Block[]) => {
  const { onMachines, takesEnd } = useContext(StepSurroundingsContext)
  return useMemo(
    () => blocks.filter(block => !(onMachines && block === 'machines') && !(!takesEnd && block === 'always')),
    [blocks, onMachines, takesEnd]
  )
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
  const management = useManagementText()
  return useCallback(
    ({ uses, description, on }: Pick<AutomationCommand, 'uses' | 'description' | 'on'>) => {
      if (isManagementStep(uses) || uses === workflowRunUses) return management.about(uses) ?? description
      const kind = type && machineTypeTargets[type]
      const own = kind && on?.[kind]?.description
      if (!own) return label('actionDescription', uses, description || '')
      const translations = ownDescriptions[kind]
      return translations ? label(translations, uses, own) : own
    },
    [label, management, type]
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
