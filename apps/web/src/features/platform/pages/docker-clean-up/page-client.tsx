'use client'

import { useState } from 'react'
import { cleanUpKinds } from '@rebroid/core/contracts/docker-values'
import { useTranslations } from 'next-intl'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { useAction } from '@/hooks/use-action'
import { sendBff } from '@/lib/http/bff'
import { localDockerHostId } from '@/shared/model/platform/docker-host'
import { pagePath } from '@/shared/navigation/path'
import { useAddressValues } from '@/shared/ui/data-grid/use-address-filters'
import { HostSelect, useSeveralHosts, type HostChoice } from '@/shared/ui/host-field'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { RelatedSettingsSection } from '@/shared/ui/platform/related-settings-section'
import { SettingsField } from '@/shared/ui/settings/settings-layout'
import { UnsavedChanges } from '@/shared/ui/settings/unsaved-changes'
import { useSavedDraft } from '@/shared/ui/settings/use-saved-draft'
import { CleanUpDialog } from './clean-up-dialog'
import { CleanUpOptions, draftOf, settingsOf } from './clean-up-options'
import { CleanUpProgress } from './clean-up-progress'
import { UnusedNow } from './unused-now'
import { useCleanUp } from './use-clean-up'
import { useCleanUpOutcome } from './use-clean-up-outcome'
import type { DockerCleanUpPreview, DockerCleanUpSettings } from '@rebroid/core/contracts/docker-clean-up'

const addressNames = ['host']
const noHosts: readonly HostChoice[] = []

export const DockerCleanUpPageClient = ({
  initialSettings,
  hosts = noHosts,
  loading = false
}: {
  initialSettings: DockerCleanUpSettings
  hosts?: readonly HostChoice[]
  loading?: boolean
}) => {
  const t = useTranslations('platformCleanUp')
  const tHosts = useTranslations('platform.hosts')
  const [address, setAddress] = useAddressValues(addressNames)
  const severalHosts = useSeveralHosts(hosts)
  // The first is Rebroid's own, where that has Docker.
  const host = hosts.find(({ id }) => id === address.host) ?? hosts[0]
  const hostId = host?.id ?? localDockerHostId
  const form = useSavedDraft({
    saved: initialSettings,
    toDraft: draftOf,
    save: draft =>
      sendBff<DockerCleanUpSettings>('/api/bff/platform/docker-clean-up/settings', settingsOf(draft), 'PATCH'),
    failed: t('page.saveFailed'),
    loading
  })
  const { run: runStart, pending: starting } = useAction()
  const cleanUp = useCleanUp(hostId, form.saved, !loading)
  useCleanUpOutcome(hostId, cleanUp.run)
  const [confirming, setConfirming] = useState<{
    hostId: string
    hostName?: string
    preview: DockerCleanUpPreview
  } | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)

  const start = async (confirmed: NonNullable<typeof confirming>) => {
    if (await runStart(() => cleanUp.start(confirmed.hostId, confirmed.preview), { failed: t('run.startFailed') }))
      setDialogOpen(false)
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
            agent={
              severalHosts && host ? (
                <SettingsField label={tHosts('column')}>
                  <HostSelect
                    hosts={hosts}
                    chosen={host}
                    className='w-full sm:w-64'
                    onHostChange={id => setAddress({ host: id === localDockerHostId ? '' : id })}
                  />
                </SettingsField>
              ) : undefined
            }
            included={new Set(cleanUpKinds.filter(kind => form.saved[kind].include))}
            preview={cleanUp.preview}
            failed={cleanUp.previewFailed}
            dirty={form.changeCount > 0}
            saving={form.pending}
            progress={cleanUp.running && cleanUp.run ? <CleanUpProgress run={cleanUp.run} /> : undefined}
            onRetry={cleanUp.retryPreview}
            onCleanUp={() => {
              if (!cleanUp.preview) return
              setConfirming({ hostId, hostName: severalHosts ? host?.name : undefined, preview: cleanUp.preview })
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
          hostName={confirming.hostName}
          preview={confirming.preview}
          open={dialogOpen}
          pending={starting}
          onOpenChange={setDialogOpen}
          onConfirm={() => void start(confirming)}
        />
      ) : null}
    </FieldChangesProvider>
  )
}
