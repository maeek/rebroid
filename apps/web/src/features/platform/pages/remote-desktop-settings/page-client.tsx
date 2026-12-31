'use client'

import { remoteDesktopPorts } from '@rebroid/core/contracts/remote-desktop-values'
import { useTranslations } from 'next-intl'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { sendBff } from '@/lib/http/bff'
import { wholeNumberBetween } from '@/lib/whole-number'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { SettingsField, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { UnsavedChanges } from '@/shared/ui/settings/unsaved-changes'
import { useSavedDraft } from '@/shared/ui/settings/use-saved-draft'
import type { RemoteDesktopSettings } from '@rebroid/core/contracts/remote-desktops'

/** The port stays in its field while the switch is off, and is not saved then. */
type Draft = { allowServer: boolean; port: string }

const draftOf = ({ serverSshPort }: RemoteDesktopSettings): Draft => ({
  allowServer: serverSshPort !== null,
  port: String(serverSshPort ?? remoteDesktopPorts.ssh)
})

/** Null while something cannot be saved. */
const settingsOf = ({ allowServer, port }: Draft): RemoteDesktopSettings | null => {
  if (!allowServer) return { serverSshPort: null }
  const serverSshPort = wholeNumberBetween(port, 1, 65_535)
  return serverSshPort === null ? null : { serverSshPort }
}

export const RemoteDesktopSettingsPageClient = ({
  initialSettings,
  loading = false
}: {
  initialSettings: RemoteDesktopSettings
  loading?: boolean
}) => {
  const t = useTranslations('platformRemoteDesktopSettings')
  const form = useSavedDraft({
    saved: initialSettings,
    toDraft: draftOf,
    save: draft =>
      sendBff<RemoteDesktopSettings>('/api/bff/platform/remote-desktop-settings', settingsOf(draft), 'PATCH'),
    failed: t('page.saveFailed'),
    loading
  })
  const { allowServer, port } = form.draft
  const isValid = settingsOf(form.draft) !== null

  return (
    <FieldChangesProvider {...form.fieldChanges}>
      <StandardPage className='gap-2'>
        <CompactPageHeader
          page='/admin/networking/remote-desktops'
          description={t('page.description')}
        />
        <PageContent>
          <fieldset
            disabled={form.disabled}
            className='min-w-0'
          >
            <SettingsSection title={t('server.title')}>
              <SettingsField
                controlId='remote-desktops-allow-server'
                field='allowServer'
                label={t('server.allow')}
                description={t('server.allowHelp')}
              >
                {loading ? (
                  <Skeleton className='h-6 w-10 rounded-full' />
                ) : (
                  <Switch
                    checked={allowServer}
                    onCheckedChange={checked => form.change({ allowServer: checked })}
                  />
                )}
              </SettingsField>
              {allowServer ? (
                <SettingsField
                  controlId='remote-desktops-server-port'
                  field='port'
                  label={t('server.port')}
                  description={t('server.portHelp')}
                  error={isValid ? undefined : t('server.portInvalid')}
                >
                  <Input
                    inputMode='numeric'
                    autoComplete='off'
                    maxLength={5}
                    className='w-24'
                    value={port}
                    onChange={event => form.change({ port: event.target.value })}
                  />
                </SettingsField>
              ) : null}
            </SettingsSection>
          </fieldset>
          <UnsavedChanges
            {...form.bar}
            saveDisabled={!isValid}
          />
        </PageContent>
      </StandardPage>
    </FieldChangesProvider>
  )
}
