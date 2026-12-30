import { useTranslations } from 'next-intl'
import { workflowAuthorizationFailure } from '@/shared/model/failures/workflow-failure'
import { useRunFailureReason } from './use-run-failure-text'
import type { AutomationRun } from '@/shared/contracts/automation'

/**
 * Why a run was not authorized. `error` is what the run keeps about it, which may name the step and the permission.
 * Only a device has the app, profile and limits that the general text names.
 */
export const useRunAuthorizationFailure = (
  code: unknown,
  targetKind: AutomationRun['targetKind'],
  error: string | null | undefined
) => {
  const t = useTranslations('sharedUi.runFailure')
  const reasonOf = useRunFailureReason()
  if (code === 'authorization_rejected') {
    const reason = error && reasonOf(error)
    if (reason) return { title: t('machineDenied'), description: reason }
    if (targetKind === 'virtual-machine' || targetKind === 'container-workspace')
      return { title: t('machineDenied'), description: t('machineDeniedDescription') }
    if (targetKind === 'container') return { title: t('machineDenied'), description: t('containerDeniedDescription') }
  }
  return workflowAuthorizationFailure(code)
}
