import { workflowRunStepLabel, workflowStepMessageKey } from '@/shared/model/workflow-action-presentation'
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

/** The name of a workflow step by its `uses`, or null where no message names it. */
export const stepMessage = (t: RootTranslator, uses: string) => {
  const key = workflowStepMessageKey(uses)
  return t.has(key as 'catalog.unknownStep') ? asDynamicTranslator(t)(key) : null
}

/** A failure names a step and a permission by their ids. This puts their names in the active language in place. */
export const namedFailureValues = (t: RootTranslator, values: MessageValues): MessageValues => ({
  ...values,
  ...(typeof values.step === 'string' && { step: stepMessage(t, values.step) ?? workflowRunStepLabel(values.step) }),
  ...(typeof values.permission === 'string' && { permission: permissionName(t, values.permission) })
})
