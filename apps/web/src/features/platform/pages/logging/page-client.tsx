'use client'

import { useRef, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { useEngineLeftOut } from '@/features/platform/system/use-engine-left-out'
import { useAction } from '@/hooks/use-action'
import { useSaveFeedback } from '@/hooks/use-save-feedback'
import { useStreamed } from '@/hooks/use-streamed'
import { sendBff } from '@/lib/http/bff'
import { pagePath } from '@/shared/navigation/path'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { UnsavedChanges } from '@/shared/ui/settings/unsaved-changes'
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
  const [saved, setSaved] = useState<LogLevelSettings>()
  const [edits, setEdits] = useState<Partial<LogLevelDraft>>({})
  const committed = saved ?? (read?.ok ? read.data : unread)
  const { run, pending: saving } = useAction()
  const [filters, setFilters] = useState<LogEntryFilters>({ service: 'all', level: 'all', search: '' })
  const entriesRef = useRef<HTMLDivElement>(null)
  const noEngine = useEngineLeftOut()
  const logs = useServiceLogs({ enabled: !noEngine })
  const entriesLeftOut = useEngineLeftOut(logs.unavailable)
  const baseline = draftFrom(committed)
  const draft: LogLevelDraft = { ...baseline, ...edits }
  const changed = changedServices(draft, baseline)
  const saveFeedback = useSaveFeedback(JSON.stringify(draft))
  const dirty = !loading && changed.length > 0

  const save = () =>
    run(
      async () => {
        saveFeedback.resetSaveFeedback()
        const answer = await sendBff<LogLevelSettings>(
          '/api/bff/platform/logging',
          { services: changed.map(service => ({ service, level: draft[service] })) },
          'PATCH'
        )
        setEdits({})
        setSaved(answer)
        saveFeedback.confirmSaved(JSON.stringify(draftFrom(answer)))
      },
      { failed: t('saveFailed') }
    )

  const discard = () => setEdits({})

  const showEntries = (service: LogService) => {
    setFilters(current => ({ ...current, service }))
    entriesRef.current?.scrollIntoView?.({ block: 'start' })
  }

  if (read?.ok === false)
    return (
      <PageLoadFailure
        title={t('unavailableTitle')}
        description={t('unavailableDescription')}
        requestId={read.failure.requestId}
        retry
      />
    )

  return (
    <FieldChangesProvider
      value={draft}
      baseline={loading ? undefined : baseline}
    >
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
            disabled={loading || saving}
            className='min-w-0'
          >
            <ServiceLogLevels
              draft={draft}
              startupLevel={committed.startupLevel}
              sources={logs.logs?.sources}
              loading={loading}
              onLevelChange={(service, level) => setEdits(current => ({ ...current, [service]: level }))}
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
                onFiltersChange={setFilters}
              />
            </div>
          )}
          <UnsavedChanges
            changeCount={dirty ? changed.length : 0}
            saving={saving}
            saved={saveFeedback.saved}
            onSave={() => void save()}
            onDiscard={discard}
          />
        </PageContent>
      </StandardPage>
    </FieldChangesProvider>
  )
}
