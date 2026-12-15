'use client'

import { useRef, useState } from 'react'
import Link from 'next/link'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { useFailureText } from '@/hooks/use-failure-text'
import { useSaveFeedback } from '@/hooks/use-save-feedback'
import { toast } from '@/hooks/use-toast'
import { sendBff } from '@/lib/http/bff'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { UnsavedChangesBar } from '@/shared/ui/settings/unsaved-changes-bar'
import { UnsavedChangesGuard } from '@/shared/ui/unsaved-changes-dialog'
import { useServiceLogs } from './model/use-service-logs'
import { ServiceLogBrowser } from './ui/service-log-browser'
import { ServiceLogLevels, type LogLevelDraft } from './ui/service-log-levels'
import type { LogEntryFilters, LogService } from './model/log-services'
import type { LogLevelSettings } from '@/shared/contracts/log-level'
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

export const LoggingPageClient = ({
  initialSettings,
  loading = false
}: {
  initialSettings: LogLevelSettings
  loading?: boolean
}) => {
  const failureText = useFailureText()
  const [committed, setCommitted] = useState(initialSettings)
  const [draft, setDraft] = useState(() => draftFrom(initialSettings))
  const [saving, setSaving] = useState(false)
  const [filters, setFilters] = useState<LogEntryFilters>({ service: 'all', level: 'all', search: '' })
  const entriesRef = useRef<HTMLDivElement>(null)
  const logs = useServiceLogs({ enabled: !loading })
  const baseline = draftFrom(committed)
  const changed = changedServices(draft, baseline)
  const saveFeedback = useSaveFeedback(JSON.stringify(draft))
  const dirty = !loading && changed.length > 0

  const save = async () => {
    saveFeedback.resetSaveFeedback()
    setSaving(true)
    try {
      const saved = await sendBff<LogLevelSettings>(
        '/api/bff/platform/logging',
        { services: changed.map(service => ({ service, level: draft[service] })) },
        'PATCH'
      )
      const next = draftFrom(saved)
      setDraft(next)
      setCommitted(saved)
      saveFeedback.confirmSaved(JSON.stringify(next))
    } catch (error) {
      toast({ title: 'Could not save the log levels', ...failureText.toastFields(error), variant: 'danger' })
    } finally {
      setSaving(false)
    }
  }

  const discard = () => setDraft(baseline)

  const showEntries = (service: LogService) => {
    setFilters(current => ({ ...current, service }))
    entriesRef.current?.scrollIntoView?.({ block: 'start' })
  }

  return (
    <FieldChangesProvider
      value={draft}
      baseline={loading ? undefined : baseline}
    >
      <StandardPage className='gap-2'>
        <CompactPageHeader
          section={{ label: 'Administration', href: '/admin' }}
          title='Service logs'
          description={
            <>
              Diagnostic output from Rebroid&apos;s own services, for troubleshooting. What people did is in the{' '}
              <Link
                href='/security/audit-log'
                className='text-primary underline-offset-4 hover:underline'
              >
                Audit log
              </Link>
              .
            </>
          }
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
              onLevelChange={(service, level) => setDraft(current => ({ ...current, [service]: level }))}
              onShowEntries={showEntries}
            />
          </fieldset>
          <div
            ref={entriesRef}
            className='min-w-0 scroll-mt-4'
          >
            <ServiceLogBrowser
              controller={logs}
              filters={filters}
              onFiltersChange={setFilters}
              disabled={loading}
            />
          </div>
          <UnsavedChangesBar
            changeCount={dirty ? changed.length : 0}
            saving={saving}
            saved={saveFeedback.saved}
            onSave={() => void save()}
            onDiscard={discard}
          />
        </PageContent>
      </StandardPage>
      <UnsavedChangesGuard
        dirty={dirty}
        onDiscard={discard}
      />
    </FieldChangesProvider>
  )
}
