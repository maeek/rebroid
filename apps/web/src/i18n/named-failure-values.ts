import { currentStepName } from '@rebroid/core/automation/definition-upgrade'
import { workflowRunStepLabel } from '@/shared/model/workflow-action-presentation'
import { areaOf } from '@/shared/permissions/access-areas'
import { allPermissionIds } from '@/shared/permissions/permissions'
import { asDynamicTranslator } from './dynamic-translator'
import type { MessageValues } from './message-key'
import type { useTranslations } from 'next-intl'

/** The root translator from `useTranslations()`. */
type RootTranslator = ReturnType<typeof useTranslations<never>>

/** The name of a permission with its area, for a text that stands outside the permission settings. */
export const permissionName = (t: RootTranslator, id: string) => {
  const permission = allPermissionIds.find(known => known === id)
  if (!permission) return id
  const translate = asDynamicTranslator(t)
  return translate('settingsUsers.permissionEditor.fullName', {
    area: translate(`settingsUsers.permissionArea.${areaOf(permission)}.name`),
    name: translate(`settingsUsers.permission.${permission}.name`)
  })
}

const stepName = (t: RootTranslator, uses: string) => {
  const key = `catalog.action.${currentStepName(uses)}`
  return t.has(key as 'catalog.unknownStep') ? asDynamicTranslator(t)(key) : workflowRunStepLabel(uses)
}

/** A failure names a step and a permission by their ids. This puts their names in the active language in place. */
export const namedFailureValues = (t: RootTranslator, values: MessageValues): MessageValues => ({
  ...values,
  ...(typeof values.step === 'string' && { step: stepName(t, values.step) }),
  ...(typeof values.permission === 'string' && { permission: permissionName(t, values.permission) })
})
