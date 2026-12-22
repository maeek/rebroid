'use client'

import { useState } from 'react'
import { cutText } from '@rebroid/core/text/cut-text'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { useFailureText } from '@/hooks/use-failure-text'
import { getBff } from '@/lib/http/bff'
import { saveDeviceShortcutAction } from '@/server/shortcuts/actions'
import { ActionResultError } from '@/shared/actions/action-result'
import { ExternalDeviceArtwork } from '@/shared/ui/app-icon/external-device-artwork'
import type { DeviceShortcut, ShortcutScope, ShortcutDeviceOption } from '@/shared/contracts/workflow-shortcut'

type Props = {
  scope: ShortcutScope
  shortcut?: DeviceShortcut
  finalFocus: () => HTMLElement | null
  onClose: () => void
  onSave: (saved: DeviceShortcut) => void
  onStale: () => void
}

export function DeviceShortcutEditor({ scope, shortcut, finalFocus, onClose, onSave, onStale }: Props) {
  const t = useTranslations('shortcuts.deviceEditor')
  const failureText = useFailureText()
  const [open, setOpen] = useState(true)
  const optionsQuery = useQuery({
    queryKey: ['shortcut-options', 'device', scope],
    queryFn: ({ signal }) =>
      getBff<ShortcutDeviceOption[]>(
        '/api/bff/shortcuts/options?' + new URLSearchParams({ kind: 'device', scope }).toString(),
        signal
      ),
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
    retry: false
  })
  const options = optionsQuery.data
  const [value, setValue] = useState(shortcut ? shortcut.target.kind + ':' + shortcut.target.targetDeviceId : '')
  const [label, setLabel] = useState(shortcut?.name ?? '')
  const [saveError, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [stale, setStale] = useState(false)
  const loadError =
    optionsQuery.isError && !optionsQuery.isFetching ? failureText.message(optionsQuery.error, t('loadFailed')) : ''
  const error = saveError || loadError
  const target = options?.find(item => item.kind + ':' + item.id === value)
  const defaultName = cutText(target?.name ?? '', 60)
  async function save() {
    if (!target || saving || stale) return
    setSaving(true)
    setError('')
    try {
      const result = await saveDeviceShortcutAction(
        { kind: 'device', name: label.trim() || defaultName, target: { kind: target.kind, targetDeviceId: target.id } },
        shortcut && { id: shortcut.id, revision: shortcut.revision }
      )
      if (!result.ok) {
        if (result.error.code === 'conflict') {
          setStale(true)
          onStale()
        }
        throw new ActionResultError(result.error)
      }
      onSave(result.data)
      setOpen(false)
    } catch (cause) {
      setError(failureText.message(cause, t('saveFailed')))
    } finally {
      setSaving(false)
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        if (!saving) setOpen(next)
      }}
      onOpenChangeComplete={next => {
        if (!next) onClose()
      }}
    >
      <DialogContent finalFocus={finalFocus}>
        <DialogHeader>
          <DialogTitle>{shortcut ? t('editTitle') : t('newTitle')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        <form
          className='grid gap-4'
          onSubmit={event => {
            event.preventDefault()
            void save()
          }}
        >
          <FormField
            layout='vertical'
            label={t('target')}
            required
            hint={options?.length === 0 ? t('noTargets') : undefined}
          >
            <SingleSelectCombobox
              value={target ? value : ''}
              onValueChange={setValue}
              disabled={saving || !options?.length}
              placeholder={options || error ? t('choose') : t('loading')}
              options={
                options?.map(item => ({
                  value: item.kind + ':' + item.id,
                  Artwork: item.kind === 'external' ? ExternalDeviceArtwork : undefined,
                  label: item.name,
                  description: item.description,
                  group: item.kind === 'managed' ? t('virtualDevices') : t('externalDevices')
                })) ?? []
              }
            />
          </FormField>
          <FormField
            layout='vertical'
            label={t('name')}
          >
            <Input
              value={label}
              onChange={event => setLabel(event.target.value)}
              placeholder={defaultName}
              maxLength={60}
              disabled={saving}
            />
          </FormField>
          {error && (
            <Notice
              tone='danger'
              title={error}
              retry={
                options
                  ? undefined
                  : { onRetry: () => void optionsQuery.refetch(), label: t('retry'), variant: 'outline' }
              }
            />
          )}
          <DialogActions
            cancelVariant='outline'
            onCancel={() => setOpen(false)}
            disabled={!target || stale}
            pending={saving}
            pendingLabel={t('saving')}
            submitLabel={t('save')}
          />
        </form>
      </DialogContent>
    </Dialog>
  )
}
