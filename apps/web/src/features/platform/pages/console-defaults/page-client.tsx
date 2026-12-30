'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { toast } from '@/hooks/use-toast'
import { pickGeneralUiSettings, type GeneralUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import { resetGeneralUiSettings, saveGeneralUiSettings } from '@/shared/model/settings/use-orchestrator-ui-settings'
import { pagePath } from '@/shared/navigation/path'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { ResourceLink } from '@/shared/ui/resource-link'
import { UnsavedChanges } from '@/shared/ui/settings/unsaved-changes'
import { useSavedDraft } from '@/shared/ui/settings/use-saved-draft'
import { ConsoleDefaultsFields } from './ui/console-defaults-fields'

export const ConsoleDefaultsPageClient = ({
  initialSettings,
  loading = false
}: {
  initialSettings: GeneralUiSettings
  loading?: boolean
}) => {
  const t = useTranslations('platformPages.consoleDefaults')
  const form = useSavedDraft({
    saved: initialSettings,
    toDraft: settings => settings,
    save: async settings => pickGeneralUiSettings(await saveGeneralUiSettings(settings)),
    failed: t('toasts.saveFailed'),
    loading
  })
  const [resetOpen, setResetOpen] = useState(false)

  const resetSettings = async () => {
    const restored = await form.replace(async () => pickGeneralUiSettings(await resetGeneralUiSettings()), {
      failed: t('toasts.resetFailed')
    })
    if (!restored) return
    setResetOpen(false)
    toast({ title: t('toasts.restored'), variant: 'success' })
  }

  return (
    <FieldChangesProvider {...form.fieldChanges}>
      <StandardPage className='gap-2'>
        <CompactPageHeader
          page='/admin/android/viewer'
          description={t.rich('header.description', {
            link: chunks => <ResourceLink href={pagePath('/admin/android/defaults')}>{chunks}</ResourceLink>
          })}
        />
        <PageContent>
          <fieldset
            disabled={form.disabled}
            className='min-w-0'
          >
            <ConsoleDefaultsFields
              settings={form.draft}
              onSettingsChange={form.change}
              onRestore={() => setResetOpen(true)}
              loading={loading}
            />
          </fieldset>
          <UnsavedChanges {...form.bar} />
        </PageContent>
        <ConfirmMutationDialog
          open={resetOpen}
          onOpenChange={setResetOpen}
          title={t('restoreDialog.title')}
          description={t('restoreDialog.description')}
          confirmLabel={t('restoreDialog.confirm')}
          pendingLabel={t('restoreDialog.pending')}
          pending={resetOpen && form.pending}
          tone='warning'
          onConfirm={() => void resetSettings()}
        />
      </StandardPage>
    </FieldChangesProvider>
  )
}
