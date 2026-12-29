'use client'

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { useAction } from '@/hooks/use-action'
import { useSaveFeedback } from '@/hooks/use-save-feedback'
import { getBff, sendBff } from '@/lib/http/bff'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { pagePath } from '@/shared/navigation/path'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { RelatedSettingsSection } from '@/shared/ui/platform/related-settings-section'
import { UnsavedChanges } from '@/shared/ui/settings/unsaved-changes'
import { DisksSection, PlacesSection, VolumesSection } from './storage-sections'
import { draftOf, settingsOf, StorageSettingsForm } from './storage-settings-form'
import type { StorageState } from '@rebroid/core/contracts/storage'

const url = '/api/bff/platform/storage'
const queryKey = ['platform', 'storage'] as const

/** Large folders take a while to add up, so their sizes arrive later. */
const isMeasuring = (state?: StorageState | null) => state?.places.some(({ size }) => size.state === 'measuring')

/** `initialState` is null while the page loads. */
export const StoragePageClient = ({ initialState }: { initialState: StorageState | null }) => {
  const t = useTranslations('platformStorage')
  const { isFeatureEnabled } = useFeatureFlags()
  const queries = useQueryClient()
  const loading = initialState === null
  const { data: state = null } = useQuery({
    queryKey,
    queryFn: ({ signal }) => getBff<StorageState>(url, signal),
    initialData: initialState ?? undefined,
    enabled: !loading,
    staleTime: 60_000,
    refetchInterval: query => (isMeasuring(query.state.data) ? 3_000 : false)
  })
  const [saved, setSaved] = useState(initialState?.settings ?? { minimumFreeGb: null })
  const [draft, setDraft] = useState(() => draftOf(saved))
  const { run, pending: saving } = useAction()
  const baseline = draftOf(saved)
  const settings = settingsOf(draft)
  const changed = settings?.minimumFreeGb !== saved.minimumFreeGb
  const saveFeedback = useSaveFeedback(JSON.stringify(draft))

  const save = () =>
    run(
      async () => {
        saveFeedback.resetSaveFeedback()
        const answer = await sendBff<StorageState>(url, settings, 'PATCH')
        queries.setQueryData(queryKey, answer)
        const next = draftOf(answer.settings)
        setSaved(answer.settings)
        setDraft(next)
        saveFeedback.confirmSaved(JSON.stringify(next))
      },
      { failed: t('page.saveFailed') }
    )

  return (
    <FieldChangesProvider
      value={draft}
      baseline={loading ? undefined : baseline}
    >
      <StandardPage className='gap-2'>
        <CompactPageHeader
          page='/admin/system/storage'
          description={t('page.description')}
        />
        <PageContent>
          <DisksSection state={state} />
          <PlacesSection state={state} />
          <VolumesSection state={state} />
          <fieldset
            disabled={loading || saving}
            className='min-w-0'
          >
            <StorageSettingsForm
              draft={draft}
              loading={loading}
              onChange={change => setDraft(current => ({ ...current, ...change }))}
            />
          </fieldset>
          <RelatedSettingsSection
            title={t('related.title')}
            pages={[
              ...(isFeatureEnabled('feature.virtual-machines')
                ? [
                    {
                      href: pagePath('/admin/virtual-machines/storage-pools'),
                      label: t('related.pools'),
                      description: t('related.poolsHelp')
                    }
                  ]
                : []),
              {
                href: pagePath('/admin/system/maintenance-tasks'),
                label: t('related.tasks'),
                description: t('related.tasksHelp')
              },
              {
                href: pagePath('/admin/system/backups'),
                label: t('related.backups'),
                description: t('related.backupsHelp')
              }
            ]}
          />
          <UnsavedChanges
            changeCount={!loading && changed ? 1 : 0}
            saveDisabled={settings === null}
            saving={saving}
            saved={saveFeedback.saved}
            onSave={() => void save()}
            onDiscard={() => setDraft(baseline)}
          />
        </PageContent>
      </StandardPage>
    </FieldChangesProvider>
  )
}
