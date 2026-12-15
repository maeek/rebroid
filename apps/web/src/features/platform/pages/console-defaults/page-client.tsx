'use client'

import { useState } from 'react'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { useFailureText } from '@/hooks/use-failure-text'
import { useSaveFeedback } from '@/hooks/use-save-feedback'
import { toast } from '@/hooks/use-toast'
import { pickGeneralUiSettings, type GeneralUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import { resetGeneralUiSettings, saveGeneralUiSettings } from '@/shared/model/settings/use-orchestrator-ui-settings'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { ResourceLink } from '@/shared/ui/resource-link'
import { UnsavedChangesBar } from '@/shared/ui/settings/unsaved-changes-bar'
import { UnsavedChangesGuard } from '@/shared/ui/unsaved-changes-dialog'
import { ConsoleDefaultsFields } from './ui/console-defaults-fields'

export const ConsoleDefaultsPageClient = ({
  initialSettings,
  loading = false
}: {
  initialSettings: GeneralUiSettings
  loading?: boolean
}) => {
  const failureText = useFailureText()
  const [settings, setSettings] = useState(initialSettings)
  const [committed, setCommitted] = useState(initialSettings)
  const [isSaving, setIsSaving] = useState(false)
  const saveFeedback = useSaveFeedback(JSON.stringify(settings))
  const [resetOpen, setResetOpen] = useState(false)
  const changeCount = Object.keys(settings).filter(
    key => settings[key as keyof GeneralUiSettings] !== committed[key as keyof GeneralUiSettings]
  ).length
  const dirty = changeCount > 0

  const saveSettings = async () => {
    saveFeedback.resetSaveFeedback()
    setIsSaving(true)
    try {
      const saved = pickGeneralUiSettings(await saveGeneralUiSettings(settings))
      setSettings(saved)
      setCommitted(saved)
      saveFeedback.confirmSaved(JSON.stringify(saved))
    } catch (error) {
      toast({
        title: 'Could not save settings',
        ...failureText.toastFields(error),
        variant: 'danger'
      })
    } finally {
      setIsSaving(false)
    }
  }

  const resetSettings = async () => {
    setIsSaving(true)
    try {
      const saved = pickGeneralUiSettings(await resetGeneralUiSettings())
      setSettings(saved)
      setCommitted(saved)
      setResetOpen(false)
      toast({ title: 'Viewer defaults restored', variant: 'success' })
    } catch (error) {
      toast({
        title: 'Could not reset settings',
        ...failureText.toastFields(error),
        variant: 'danger'
      })
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <FieldChangesProvider
      value={settings}
      baseline={loading ? undefined : committed}
    >
      <StandardPage className='gap-2'>
        <CompactPageHeader
          section={{ label: 'Administration', href: '/admin' }}
          title='Viewer defaults'
          description={
            <>
              Starting viewer and list settings for everyone. Android app settings are in{' '}
              <ResourceLink href='/platform/runtime'>Android defaults</ResourceLink>.
            </>
          }
        />
        <PageContent>
          <fieldset
            disabled={loading || isSaving}
            className='min-w-0'
          >
            <ConsoleDefaultsFields
              settings={settings}
              onSettingsChange={patch => setSettings(current => ({ ...current, ...patch }))}
              onRestore={() => setResetOpen(true)}
              loading={loading}
            />
          </fieldset>
          <UnsavedChangesBar
            changeCount={loading ? 0 : changeCount}
            saving={isSaving && !resetOpen}
            saved={saveFeedback.saved}
            onSave={() => void saveSettings()}
            onDiscard={() => setSettings(committed)}
          />
        </PageContent>
        <ConfirmMutationDialog
          open={resetOpen}
          onOpenChange={setResetOpen}
          title='Restore viewer defaults?'
          description='This restores the default app list refresh interval and streaming settings for everyone.'
          confirmLabel='Restore defaults'
          pendingLabel='Restoring…'
          pending={resetOpen && isSaving}
          tone='warning'
          onConfirm={() => void resetSettings()}
        />
      </StandardPage>
      <UnsavedChangesGuard
        dirty={!loading && dirty}
        onDiscard={() => setSettings(committed)}
      />
    </FieldChangesProvider>
  )
}
