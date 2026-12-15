'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { requestApplicationDeletionAction } from '@/server/orchestrator/applications/actions/lifecycle/lifecycle-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { notifyRecentAppsUpdated } from '@/shared/model/recent-apps/recent-apps'
import { useOrchestratorUiSettings } from '@/shared/model/settings/use-orchestrator-ui-settings'
import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { OrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'

export type AppDeletionTrigger = { disabled: boolean; label: string; onSelect: () => void }

/**
 * Deletes the app, or cancels its provisioning, after confirmation. Render `dialog` once and give `trigger` to the
 * control that asks for it; the dialog stays mounted when the trigger lives in a menu that closes.
 */
export const useAppDeletion = (app: AppDefinition | undefined, initialSettings: OrchestratorUiSettings) => {
  const failureText = useFailureText()
  const [open, setOpen] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const router = useRouter()
  const settings = useOrchestratorUiSettings(initialSettings)
  const isProvisioning = app?.status === 'provisioning'
  const deleteImpact = isProvisioning
    ? 'Rebroid stops setup and removes the partially created app.'
    : 'Rebroid permanently removes the app and its runtime resources.'
  const profileImpact = settings.removeDataOnDelete
    ? 'This also deletes saved profile data.'
    : 'Rebroid keeps saved profile data where possible.'

  const handleDelete = async () => {
    if (!app) return

    setIsDeleting(true)
    try {
      unwrapActionResult(await requestApplicationDeletionAction(app.id))
      notifyRecentAppsUpdated()
      setOpen(false)
      router.push('/devices')
    } catch (error) {
      toast({
        title: isProvisioning ? 'Could not cancel app provisioning' : 'Could not delete app',
        ...failureText.toastFields(error),
        variant: 'danger'
      })
      setIsDeleting(false)
    }
  }

  const trigger: AppDeletionTrigger = {
    disabled: !app || app.status === 'removing' || isDeleting,
    label: isProvisioning ? 'Cancel provisioning' : 'Delete app',
    onSelect: () => setOpen(true)
  }
  const dialog = (
    <ConfirmMutationDialog
      open={open}
      title={isProvisioning ? `Cancel provisioning for ${app?.name}?` : `Delete ${app?.name ?? 'app'}?`}
      description={`${deleteImpact} ${profileImpact}`}
      confirmLabel={isProvisioning ? 'Cancel and delete' : 'Delete app'}
      pendingLabel={isProvisioning ? 'Cancelling…' : 'Deleting…'}
      pending={isDeleting}
      onOpenChange={setOpen}
      onConfirm={() => void handleDelete()}
    />
  )

  return { trigger, dialog }
}
