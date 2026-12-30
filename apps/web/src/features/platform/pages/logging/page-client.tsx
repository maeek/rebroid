'use client'

import { useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { useEngineLeftOut } from '@/features/platform/system/use-engine-left-out'
import { useStreamed } from '@/hooks/use-streamed'
import { sendBff } from '@/lib/http/bff'
import { pagePath } from '@/shared/navigation/path'
import { useAddressFilters } from '@/shared/ui/data-grid/use-address-filters'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { UnsavedChanges } from '@/shared/ui/settings/unsaved-changes'
import { useSavedDraft } from '@/shared/ui/settings/use-saved-draft'
import { logLevelFilters, logServices } from './model/log-services'
import { useServiceLogs } from './model/use-service-logs'
import { ServiceLogBrowser } from './ui/service-log-browser'
import { ServiceLogLevels, type LogLevelDraft } from './ui/service-log-levels'
import type { LogEntryFilters, LogService } from './model/log-services'
import type { LogLevelSettings } from '@/shared/contracts/log-level'
import type { PageRead, Streamed } from '@/shared/model/streamed'
import type { AdjustableLogService } from '@rebroid/core/logging/log-level'

const draftFrom = (settings: LogLevelSettings): LogLevelDraft => {
  const level = (service: AdjustableLogService) =>
    settings.services.find(entry => entry.service === service)?.level ?? settings.startupLevel
  return {
    orchestrator: level('orchestrator'),
    web: level('web'),
    'display-sidecar': level('display-sidecar'),
    'external-adb': level('external-adb')
  }
}

const changedServices = (draft: LogLevelDraft, committed: LogLevelDraft) =>
  (Object.keys(draft) as AdjustableLogService[]).filter(service => draft[service] !== committed[service])

const filterChoices = { service: logServices.map(({ service }) => service), level: logLevelFilters }

/** Shown nowhere: the levels have placeholders until they are read. */
const unread: LogLevelSettings = { startupLevel: 'info', services: [] }

export const LoggingPageClient = ({
  source
}: {
  /** Without it the page still loads. */
  source?: Streamed<PageRead<LogLevelSettings>>
}) => {
  const t = useTranslations('platformLogging.page')
  const { data: read } = useStreamed(source)
  const loading = !read
  const form = useSavedDraft({
    saved: read?.ok ? read.data : unread,
    toDraft: draftFrom,
    save: (draft, saved) => {
      const levels = changedServices(draft, draftFrom(saved)).map(service => ({ service, level: draft[service] }))
      return sendBff<LogLevelSettings>('/api/bff/platform/logging', { services: levels }, 'PATCH')
    },
    failed: t('saveFailed'),
    loading
  })
  const { filters: addressed, setFilters } = useAddressFilters(filterChoices)
  // What people search logs for can be a secret, so the text stays out of the address.
  const [search, setSearch] = useState('')
  const filters = useMemo<LogEntryFilters>(() => ({ ...addressed, search }), [addressed, search])
  const entriesRef = useRef<HTMLDivElement>(null)
  const noEngine = useEngineLeftOut()
  const logs = useServiceLogs({ enabled: !noEngine })
  const entriesLeftOut = useEngineLeftOut(logs.unavailable)

  const showEntries = (service: LogService) => {
    setFilters({ service })
    entriesRef.current?.scrollIntoView?.({ block: 'start' })
  }

  if (read?.ok === false)
    return (
      <PageLoadFailure
        title={t('unavailableTitle')}
        description={t('unavailableDescription')}
        failure={read.failure}
      />
    )

  return (
    <FieldChangesProvider {...form.fieldChanges}>
      <StandardPage className='gap-2'>
        <CompactPageHeader
          page='/admin/system/logs'
          description={t.rich('description', {
            link: chunks => (
              <Link
                href={pagePath('/admin/security/audit-log')}
                className='text-primary underline-offset-4 hover:underline'
              >
                {chunks}
              </Link>
            )
          })}
        />
        <PageContent className='gap-8'>
          <fieldset
            disabled={form.disabled}
            className='min-w-0'
          >
            <ServiceLogLevels
              draft={form.draft}
              startupLevel={form.saved.startupLevel}
              sources={logs.logs?.sources}
              loading={loading}
              onLevelChange={(service, level) => form.change({ [service]: level })}
              onShowEntries={entriesLeftOut ? undefined : showEntries}
            />
          </fieldset>
          {entriesLeftOut ? null : (
            <div
              ref={entriesRef}
              className='min-w-0 scroll-mt-4'
            >
              <ServiceLogBrowser
                controller={logs}
                filters={filters}
                onFiltersChange={next => {
                  setSearch(next.search)
                  setFilters({ service: next.service, level: next.level })
                }}
              />
            </div>
          )}
          <UnsavedChanges {...form.bar} />
        </PageContent>
      </StandardPage>
    </FieldChangesProvider>
  )
}
