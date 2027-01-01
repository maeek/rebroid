import { useCallback } from 'react'
import { isManagementStep } from '@rebroid/core/automation/management/action'
import { workflowRunUses } from '@rebroid/core/automation/workflow-run-step'
import { useTranslations } from 'next-intl'
import {
  automationActionGroupKeys,
  workflowRunStepLabel,
  workflowStepMessageKey
} from '@/shared/model/workflow-action-presentation'
import { asDynamicTranslator } from './dynamic-translator'
import { stepMessage } from './named-failure-values'

/**
 * Labels the orchestrator defines (workflow actions, action groups, condition operators, maintenance actions and the
 * built-in maintenance tasks by their key). The UI looks up `catalog.<kind>.<id>` and shows the backend's own label when
 * there is no message, so new items are never blank.
 */
export type CatalogKind =
  | 'action'
  | 'actionDescription'
  | 'containerActionDescription'
  | 'virtualMachineActionDescription'
  | 'containerWorkspaceActionDescription'
  | 'actionGroup'
  | 'operator'
  | 'maintenanceAction'
  | 'maintenanceActionDescription'
  | 'maintenanceTask'

type RootTranslator = ReturnType<typeof useTranslations<never>>
type CatalogTranslator = ReturnType<typeof useTranslations<'catalog'>>

const catalogLabel = (t: CatalogTranslator, kind: CatalogKind, id: string, fallback: string): string => {
  if (!id || id.split('.').some(part => !part)) return fallback
  const key = `${kind}.${id}` as Parameters<CatalogTranslator['has']>[0]
  if (!t.has(key) || typeof t.raw(key) !== 'string') return fallback
  return t(key)
}

/** What a management step does. Its texts are with those of its fields. */
const managementStepText = (t: RootTranslator, uses: string) => {
  const key = workflowStepMessageKey(uses).replace(/\.name$/, '.about')
  return t.has(key as 'catalog.unknownStep') ? asDynamicTranslator(t)(key) : undefined
}

/** `(kind, id, fallback) => label` in the active language. */
export const useCatalogLabel = () => {
  const t = useTranslations('catalog')
  const root = useTranslations()
  return useCallback(
    (kind: CatalogKind, id: string, fallback: string) => {
      const managesRebroid = isManagementStep(id) || id === workflowRunUses
      if (managesRebroid && kind === 'action') return stepMessage(root, id) ?? fallback
      if (managesRebroid && kind === 'actionDescription') return managementStepText(root, id) ?? fallback
      return catalogLabel(t, kind, id, fallback)
    },
    [t, root]
  )
}

/** The label of a workflow action group such as `Device & apps`. */
export const useActionGroupLabel = () => {
  const label = useCatalogLabel()
  return useCallback(
    (group: keyof typeof automationActionGroupKeys) => label('actionGroup', automationActionGroupKeys[group], group),
    [label]
  )
}

/** The label of a workflow step or run step by its `uses`, in the active language. */
export const useWorkflowStepLabel = () => {
  const t = useTranslations()
  return useCallback(
    (uses: string) => {
      const english = workflowRunStepLabel(uses)
      return stepMessage(t, uses) ?? (english === workflowRunStepLabel('') ? t('catalog.unknownStep') : english)
    },
    [t]
  )
}
