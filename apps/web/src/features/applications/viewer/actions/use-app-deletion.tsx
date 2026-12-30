'use client'

import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { requestApplicationDeletionAction } from '@/server/orchestrator/applications/actions/lifecycle/lifecycle-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { forgetSeenMachines } from '@/shared/model/machines/seen-machines'
import { notifyRecentAppsUpdated } from '@/shared/model/recent-apps/recent-apps'
import { useOrchestratorUiSettings } from '@/shared/model/settings/use-orchestrator-ui-settings'
import { deviceRef } from '@/shared/model/workflows/machine-refs'
import { pagePath } from '@/shared/navigation/path'
import { RunAwareDescription } from '@/shared/ui/machine-state/machine-run-warning'
import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { OrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'

export type AppDeletionTrigger = { disabled: boolean; label: string; onSelect: () => void }

/**
 * Deletes the app, or cancels its provisioning, after confirmation. Render `dialog` once and give `trigger` to the
 * control that asks for it; the dialog stays mounted when the trigger lives in a menu that closes.
 */
export const useAppDeletion = (app: AppDefinition | undefined, initialSettings: OrchestratorUiSettings) => {
  const t = useTranslations('viewer.actions.delete')
  const failureText = useFailureText()
  const [open, setOpen] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const router = useRouter()
  const client = useQueryClient()
  const settings = useOrchestratorUiSettings(initialSettings)
  const isProvisioning = app?.status === 'provisioning'
  const deleteImpact = isProvisioning ? t('provisioningImpact') : t('deleteImpact')
  const profileImpact = settings.removeDataOnDelete ? t('profileDataDeleted') : t('profileDataKept')

  const handleDelete = async () => {
    if (!app) return

    setIsDeleting(true)
    try {
      unwrapActionResult(await requestApplicationDeletionAction(app.id))
      notifyRecentAppsUpdated()
      setOpen(false)
      forgetSeenMachines(client)
      router.push(pagePath('/machines'))
    } catch (error) {
      toast({
        title: isProvisioning ? t('cancelFailed') : t('deleteFailed'),
        ...failureText.toastFields(error),
        variant: 'danger'
      })
      setIsDeleting(false)
    }
  }

  const trigger: AppDeletionTrigger = {
    disabled: !app || app.status === 'removing' || isDeleting,
    label: isProvisioning ? t('cancelProvisioning') : t('deleteApp'),
    onSelect: () => setOpen(true)
  }
  const dialog = (
    <ConfirmMutationDialog
      open={open}
      title={
        isProvisioning
          ? t('cancelTitle', { name: app?.name ?? '' })
          : t('deleteTitle', { name: app?.name ?? t('appFallback') })
      }
      description={
        <RunAwareDescription machines={[deviceRef(undefined, app)]}>
          {t('description', { impact: deleteImpact, profileImpact })}
        </RunAwareDescription>
      }
      confirmLabel={isProvisioning ? t('cancelConfirm') : t('deleteApp')}
      pendingLabel={isProvisioning ? t('cancelling') : t('deleting')}
      pending={isDeleting}
      onOpenChange={setOpen}
      onConfirm={() => void handleDelete()}
    />
  )

  return { trigger, dialog }
}
