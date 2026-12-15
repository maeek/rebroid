'use client'

import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { useUnsavedNavigation } from '@/hooks/use-unsaved-navigation'

export const UnsavedChangesDialog = ({
  navigation,
  description
}: {
  navigation: Pick<
    ReturnType<typeof useUnsavedNavigation>,
    'confirmPendingNavigation' | 'pendingNavigation' | 'cancelPendingNavigation'
  >
  description?: string
}) => {
  const t = useTranslations('sharedUi.unsavedChanges')
  return (
    <ConfirmMutationDialog
      open={Boolean(navigation.pendingNavigation)}
      title={t('title')}
      description={description ?? t('description')}
      tone='warning'
      cancelLabel={t('keepEditing')}
      confirmLabel={t('leave')}
      onConfirm={navigation.confirmPendingNavigation}
      onOpenChange={open => {
        if (!open) navigation.cancelPendingNavigation()
      }}
    />
  )
}

export const UnsavedChangesGuard = ({
  dirty,
  preservesDraft,
  onDiscard
}: {
  dirty: boolean
  onDiscard: () => void
  preservesDraft?: (destination: URL, current: URL) => boolean
}) => {
  const router = useRouter()
  const navigation = useUnsavedNavigation({ hasUnsavedChanges: dirty, push: router.push, preservesDraft, onDiscard })
  return <UnsavedChangesDialog navigation={navigation} />
}
