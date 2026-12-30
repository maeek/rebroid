'use client'

import { useState } from 'react'
import { cleanUpKinds } from '@rebroid/core/contracts/docker-values'
import { useTranslations } from 'next-intl'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { useAction } from '@/hooks/use-action'
import { sendBff } from '@/lib/http/bff'
import { pagePath } from '@/shared/navigation/path'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { RelatedSettingsSection } from '@/shared/ui/platform/related-settings-section'
import { UnsavedChanges } from '@/shared/ui/settings/unsaved-changes'
import { useSavedDraft } from '@/shared/ui/settings/use-saved-draft'
import { CleanUpDialog } from './clean-up-dialog'
import { CleanUpOptions, draftOf, settingsOf } from './clean-up-options'
import { CleanUpProgress } from './clean-up-progress'
import { UnusedNow } from './unused-now'
import { useCleanUp } from './use-clean-up'
import { useCleanUpOutcome } from './use-clean-up-outcome'
import type { DockerCleanUpPreview, DockerCleanUpSettings } from '@rebroid/core/contracts/docker-clean-up'

export const DockerCleanUpPageClient = ({
  initialSettings,
  loading = false
}: {
  initialSettings: DockerCleanUpSettings
  loading?: boolean
}) => {
  const t = useTranslations('platformCleanUp')
  const form = useSavedDraft({
    saved: initialSettings,
    toDraft: draftOf,
    save: draft =>
      sendBff<DockerCleanUpSettings>('/api/bff/platform/docker-clean-up/settings', settingsOf(draft), 'PATCH'),
    failed: t('page.saveFailed'),
    loading
  })
  const { run: runStart, pending: starting } = useAction()
  const cleanUp = useCleanUp(form.saved, !loading)
  useCleanUpOutcome(cleanUp.run)
  const [confirming, setConfirming] = useState<DockerCleanUpPreview | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)

  const start = async (confirmed: DockerCleanUpPreview) => {
    if (await runStart(() => cleanUp.start(confirmed), { failed: t('run.startFailed') })) setDialogOpen(false)
  }

  return (
    <FieldChangesProvider {...form.fieldChanges}>
      <StandardPage className='gap-2'>
        <CompactPageHeader
          page='/admin/docker/clean-up'
          description={t('page.description')}
        />
        <PageContent>
          <UnusedNow
            included={new Set(cleanUpKinds.filter(kind => form.saved[kind].include))}
            preview={cleanUp.preview}
            failed={cleanUp.previewFailed}
            dirty={form.changeCount > 0}
            saving={form.pending}
            progress={cleanUp.running && cleanUp.run ? <CleanUpProgress run={cleanUp.run} /> : undefined}
            onRetry={cleanUp.retryPreview}
            onCleanUp={() => {
              setConfirming(cleanUp.preview)
              setDialogOpen(true)
            }}
          />
          <fieldset
            disabled={form.disabled}
            className='min-w-0'
          >
            <CleanUpOptions
              draft={form.draft}
              loading={loading}
              onChange={form.change}
            />
          </fieldset>
          <RelatedSettingsSection
            title={t('related.title')}
            pages={[
              {
                href: pagePath('/admin/system/maintenance-tasks'),
                label: t('related.tasks'),
                description: t('related.tasksHelp')
              },
              {
                href: pagePath('/admin/system/storage'),
                label: t('related.storage'),
                description: t('related.storageHelp')
              }
            ]}
          />
          <UnsavedChanges
            {...form.bar}
            saveDisabled={settingsOf(form.draft) === null}
          />
        </PageContent>
      </StandardPage>
      {confirming ? (
        <CleanUpDialog
          preview={confirming}
          open={dialogOpen}
          pending={starting}
          onOpenChange={setDialogOpen}
          onConfirm={() => void start(confirming)}
        />
      ) : null}
    </FieldChangesProvider>
  )
}
