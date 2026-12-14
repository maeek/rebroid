'use client'

import { useState } from 'react'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { useSaveFeedback } from '@/hooks/use-save-feedback'
import { toast } from '@/hooks/use-toast'
import { failureToastFields } from '@/lib/error-utils'
import { sendBff } from '@/lib/http/bff'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { UnsavedChangesBar } from '@/shared/ui/settings/unsaved-changes-bar'
import { UnsavedChangesGuard } from '@/shared/ui/unsaved-changes-dialog'
import { LogLevelFields } from './ui/log-level-fields'
import type { LogLevelSettings } from '@/shared/contracts/log-level'

export const LoggingPageClient = ({
  initialSettings,
  loading = false
}: {
  initialSettings: LogLevelSettings
  loading?: boolean
}) => {
  const [level, setLevel] = useState(initialSettings.level)
  const [committed, setCommitted] = useState(initialSettings)
  const [saving, setSaving] = useState(false)
  const saveFeedback = useSaveFeedback(level)
  const dirty = level !== committed.level

  const save = async () => {
    saveFeedback.resetSaveFeedback()
    setSaving(true)
    try {
      const saved = await sendBff<LogLevelSettings>('/api/bff/platform/logging', { level }, 'PATCH')
      setLevel(saved.level)
      setCommitted(saved)
      saveFeedback.confirmSaved(saved.level)
    } catch (error) {
      toast({ title: 'Could not save the log level', ...failureToastFields(error), variant: 'danger' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <FieldChangesProvider
      value={{ level }}
      baseline={loading ? undefined : { level: committed.level }}
    >
      <StandardPage className='gap-2'>
        <CompactPageHeader
          section={{ label: 'Administration', href: '/admin' }}
          title='Logging'
          description='What Rebroid writes to its container logs. Read them with docker compose logs.'
        />
        <PageContent>
          <fieldset
            disabled={loading || saving}
            className='min-w-0'
          >
            <LogLevelFields
              level={level}
              startupLevel={committed.startupLevel}
              onLevelChange={setLevel}
              loading={loading}
            />
          </fieldset>
          <UnsavedChangesBar
            changeCount={!loading && dirty ? 1 : 0}
            saving={saving}
            saved={saveFeedback.saved}
            onSave={() => void save()}
            onDiscard={() => setLevel(committed.level)}
          />
        </PageContent>
      </StandardPage>
      <UnsavedChangesGuard
        dirty={!loading && dirty}
        onDiscard={() => setLevel(committed.level)}
      />
    </FieldChangesProvider>
  )
}
