'use client'

import { useState } from 'react'
import { remoteDesktopPorts } from '@rebroid/core/contracts/remote-desktop-values'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { useAction } from '@/hooks/use-action'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { getBff, sendBff } from '@/lib/http/bff'
import { wholeNumberBetween } from '@/lib/whole-number'
import { DocsLink } from '@/shared/ui/docs-link'
import type { RemoteDesktopSettings } from '@rebroid/core/contracts/remote-desktops'

const url = '/api/bff/platform/remote-desktop-settings'

const ServerSshForm = ({ saved, onSaved }: { saved: RemoteDesktopSettings; onSaved: () => void }) => {
  const t = useTranslations('platformRemoteDesktopSettings')
  const { run, pending, failure } = useAction()
  const [allowed, setAllowed] = useState(saved.serverSshPort !== null)
  const [port, setPort] = useState(String(saved.serverSshPort ?? remoteDesktopPorts.ssh))
  const validPort = wholeNumberBetween(port, 1, 65_535)
  const wanted = allowed ? validPort : null
  const invalid = allowed && validPort === null

  const save = () =>
    run(async () => {
      await sendBff<RemoteDesktopSettings>(url, { serverSshPort: wanted }, 'PATCH')
      toast({ title: wanted === null ? t('savedOff') : t('savedOn', { port: String(wanted) }), variant: 'success' })
      onSaved()
    })

  return (
    <DialogForm
      submitLabel={t('save')}
      pendingLabel={t('saving')}
      pending={pending}
      submitDisabled={invalid || wanted === saved.serverSshPort}
      failure={failure}
      failureTitle={t('saveFailed')}
      onSubmit={() => void save()}
    >
      <FormField
        layout='horizontal'
        label={t('allow')}
        description={t('allowHelp')}
      >
        <Switch
          checked={allowed}
          onCheckedChange={setAllowed}
        />
      </FormField>
      {allowed ? (
        <FormField
          layout='horizontal'
          label={t('port')}
          description={t('portHelp')}
          error={invalid ? t('portInvalid') : undefined}
        >
          <Input
            inputMode='numeric'
            autoComplete='off'
            maxLength={5}
            className='w-24'
            value={port}
            onChange={event => setPort(event.target.value)}
          />
        </FormField>
      ) : null}
    </DialogForm>
  )
}

const ServerSshDialogBody = ({ onSaved }: { onSaved: () => void }) => {
  const t = useTranslations('platformRemoteDesktopSettings')
  const failureText = useFailureText()
  const settings = useQuery({
    queryKey: ['platform', 'remote-desktop-settings'],
    queryFn: ({ signal }) => getBff<RemoteDesktopSettings>(url, signal),
    // The form starts once, with what is saved now.
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false
  })
  if (settings.data)
    return (
      <ServerSshForm
        saved={settings.data}
        onSaved={onSaved}
      />
    )
  if (settings.error)
    return (
      <Notice
        tone='danger'
        title={t('loadFailed')}
        description={failureText.message(settings.error)}
        retry={{ onRetry: () => void settings.refetch(), pending: settings.isFetching, variant: 'outline' }}
      />
    )
  return <Skeleton className='h-16 w-full rounded-control' />
}

/** Whether remote desktops reach Rebroid's own server over SSH, on the row of the feature that it belongs to. */
export const ServerSshSetting = () => {
  const t = useTranslations('platformRemoteDesktopSettings')
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button
        type='button'
        size='sm'
        variant='outline'
        onClick={() => setOpen(true)}
      >
        {t('open')}
      </Button>
      <FormDialog
        open={open}
        onOpenChange={setOpen}
        size='md'
        title={t('title')}
        description={t.rich('description', {
          guide: chunks => <DocsLink to='deployment#ssh-to-the-rebroid-server'>{chunks}</DocsLink>
        })}
      >
        <ServerSshDialogBody onSaved={() => setOpen(false)} />
      </FormDialog>
    </>
  )
}
