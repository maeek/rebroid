import { useTranslations } from 'next-intl'
import { workflowAuthorizationFailure } from '@/shared/model/failures/workflow-failure'
import type { AutomationRun } from '@/shared/contracts/automation'

/** Why a run was not authorized. Only a device has the app, profile and limits that the general text names. */
export const useRunAuthorizationFailure = (code: unknown, targetKind: AutomationRun['targetKind']) => {
  const t = useTranslations('sharedUi.runFailure')
  if (code === 'authorization_rejected') {
    if (targetKind === 'virtual-machine' || targetKind === 'container-workspace')
      return { title: t('machineDenied'), description: t('machineDeniedDescription') }
    if (targetKind === 'container') return { title: t('machineDenied'), description: t('containerDeniedDescription') }
  }
  return workflowAuthorizationFailure(code)
}
