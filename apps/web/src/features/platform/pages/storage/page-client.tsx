'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { getBff, sendBff } from '@/lib/http/bff'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { pagePath } from '@/shared/navigation/path'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { RelatedSettingsSection } from '@/shared/ui/platform/related-settings-section'
import { UnsavedChanges } from '@/shared/ui/settings/unsaved-changes'
import { useSavedDraft } from '@/shared/ui/settings/use-saved-draft'
import { DisksSection, PlacesSection, ShortDisksNotice, VolumesSection } from './storage-sections'
import { draftOf, settingsOf, StorageSettingsForm } from './storage-settings-form'
import type { StorageSettings, StorageState } from '@rebroid/core/contracts/storage'

const url = '/api/bff/platform/storage'
const queryKey = ['platform', 'storage'] as const

/** Large folders take a while to add up, so their sizes arrive later. */
const isMeasuring = (state?: StorageState | null) => state?.places.some(({ size }) => size.state === 'measuring')

/** Shown nowhere: the fields have placeholders until the settings are read. */
const unread: StorageSettings = { minimumFreeGb: null }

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
  const form = useSavedDraft({
    saved: state?.settings ?? unread,
    toDraft: draftOf,
    save: async draft => {
      const answer = await sendBff<StorageState>(url, settingsOf(draft), 'PATCH')
      queries.setQueryData(queryKey, answer)
      return answer.settings
    },
    failed: t('page.saveFailed'),
    loading,
    countChanges: (draft, saved) => (settingsOf(draft)?.minimumFreeGb === saved.minimumFreeGb ? 0 : 1)
  })

  return (
    <FieldChangesProvider {...form.fieldChanges}>
      <StandardPage className='gap-2'>
        <CompactPageHeader
          page='/admin/system/storage'
          description={t('page.description')}
        />
        <PageContent>
          <ShortDisksNotice state={state} />
          <DisksSection state={state} />
          <PlacesSection state={state} />
          <VolumesSection state={state} />
          <fieldset
            disabled={form.disabled}
            className='min-w-0'
          >
            <StorageSettingsForm
              draft={form.draft}
              loading={loading}
              onChange={form.change}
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
            {...form.bar}
            saveDisabled={settingsOf(form.draft) === null}
          />
        </PageContent>
      </StandardPage>
    </FieldChangesProvider>
  )
}
