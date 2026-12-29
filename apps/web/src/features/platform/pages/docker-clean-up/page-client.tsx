'use client'

import { useState } from 'react'
import { cleanUpKinds } from '@rebroid/core/contracts/docker-values'
import { useTranslations } from 'next-intl'
import { countFieldChanges, FieldChangesProvider } from '@/components/ui/field-changes'
import { useAction } from '@/hooks/use-action'
import { useSaveFeedback } from '@/hooks/use-save-feedback'
import { sendBff } from '@/lib/http/bff'
import { pagePath } from '@/shared/navigation/path'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { RelatedSettingsSection } from '@/shared/ui/platform/related-settings-section'
import { UnsavedChanges } from '@/shared/ui/settings/unsaved-changes'
import { CleanUpDialog } from './clean-up-dialog'
import { CleanUpOptions, draftOf, settingsOf } from './clean-up-options'
import { CleanUpProgress } from './clean-up-progress'
import { UnusedNow } from './unused-now'
import { useCleanUp } from './use-clean-up'
import type { DockerCleanUpPreview, DockerCleanUpSettings } from '@rebroid/core/contracts/docker-clean-up'

export const DockerCleanUpPageClient = ({
  initialSettings,
  loading = false
}: {
  initialSettings: DockerCleanUpSettings
  loading?: boolean
}) => {
  const t = useTranslations('platformCleanUp')
  const [saved, setSaved] = useState(initialSettings)
  const [draft, setDraft] = useState(() => draftOf(initialSettings))
  const { run: runSave, pending: saving } = useAction()
  const { run: runStart, pending: starting } = useAction()
  const cleanUp = useCleanUp(saved, !loading)
  const [confirming, setConfirming] = useState<DockerCleanUpPreview | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const baseline = draftOf(saved)
  const settings = settingsOf(draft)
  const changeCount = loading ? 0 : countFieldChanges(draft, baseline)
  const saveFeedback = useSaveFeedback(JSON.stringify(draft))

  const save = () =>
    runSave(
      async () => {
        saveFeedback.resetSaveFeedback()
        const answer = await sendBff<DockerCleanUpSettings>(
          '/api/bff/platform/docker-clean-up/settings',
          settings,
          'PATCH'
        )
        const next = draftOf(answer)
        setSaved(answer)
        setDraft(next)
        saveFeedback.confirmSaved(JSON.stringify(next))
      },
      { failed: t('page.saveFailed') }
    )

  const start = async (confirmed: DockerCleanUpPreview) => {
    if (await runStart(() => cleanUp.start(confirmed), { failed: t('run.startFailed') })) setDialogOpen(false)
  }

  return (
    <FieldChangesProvider
      value={draft}
      baseline={loading ? undefined : baseline}
    >
      <StandardPage className='gap-2'>
        <CompactPageHeader
          page='/admin/docker/clean-up'
          description={t('page.description')}
        />
        <PageContent>
          <UnusedNow
            included={new Set(cleanUpKinds.filter(kind => saved[kind].include))}
            preview={cleanUp.preview}
            failed={cleanUp.previewFailed}
            dirty={changeCount > 0}
            running={cleanUp.running}
            saving={saving}
            progress={cleanUp.run ? <CleanUpProgress run={cleanUp.run} /> : undefined}
            onRetry={cleanUp.retryPreview}
            onCleanUp={() => {
              setConfirming(cleanUp.preview)
              setDialogOpen(true)
            }}
          />
          <fieldset
            disabled={loading || saving}
            className='min-w-0'
          >
            <CleanUpOptions
              draft={draft}
              loading={loading}
              onChange={setDraft}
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
            changeCount={changeCount}
            saveDisabled={settings === null}
            saving={saving}
            saved={saveFeedback.saved}
            onSave={() => void save()}
            onDiscard={() => setDraft(baseline)}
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
