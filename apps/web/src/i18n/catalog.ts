import { useCallback } from 'react'
import { currentStepName } from '@rebroid/core/automation/definition-upgrade'
import { useTranslations } from 'next-intl'
import { automationActionGroupKeys, workflowRunStepLabel } from '@/shared/model/workflow-action-presentation'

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

type CatalogTranslator = ReturnType<typeof useTranslations<'catalog'>>

const catalogLabel = (t: CatalogTranslator, kind: CatalogKind, id: string, fallback: string): string => {
  if (!id || id.split('.').some(part => !part)) return fallback
  const key = `${kind}.${id}` as Parameters<CatalogTranslator['has']>[0]
  if (!t.has(key) || typeof t.raw(key) !== 'string') return fallback
  return t(key)
}

/** `(kind, id, fallback) => label` in the active language. */
export const useCatalogLabel = () => {
  const t = useTranslations('catalog')
  return useCallback((kind: CatalogKind, id: string, fallback: string) => catalogLabel(t, kind, id, fallback), [t])
}

/** The label of a workflow action group such as `Device & apps`. */
export const useActionGroupLabel = () => {
  const label = useCatalogLabel()
  return useCallback(
    (group: keyof typeof automationActionGroupKeys) => label('actionGroup', automationActionGroupKeys[group], group),
    [label]
  )
}

/** The label of a workflow step or run step by its `uses`, translated when the catalog knows it. */
export const useWorkflowStepLabel = () => {
  const t = useTranslations('catalog')
  return useCallback(
    (uses: string) => {
      const english = workflowRunStepLabel(uses)
      return catalogLabel(
        t,
        'action',
        currentStepName(uses),
        english === workflowRunStepLabel('') ? t('unknownStep') : english
      )
    },
    [t]
  )
}
