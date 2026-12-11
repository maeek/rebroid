'use client'

import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from '@/components/ui/dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { getDisplayErrorMessage } from '@/lib/error-utils'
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
    optionsQuery.isError && !optionsQuery.isFetching
      ? getDisplayErrorMessage(optionsQuery.error, 'Could not load devices.')
      : ''
  const error = saveError || loadError
  const target = options?.find(item => item.kind + ':' + item.id === value)
  const defaultName = target?.name.slice(0, 60) ?? ''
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
      setError(getDisplayErrorMessage(cause, 'Could not save this shortcut.'))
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
          <DialogTitle>{shortcut ? 'Edit device shortcut' : 'New device shortcut'}</DialogTitle>
          <DialogDescription>Open an app or device directly from My shortcuts.</DialogDescription>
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
            label='App or device'
            required
            hint={options?.length === 0 ? 'No apps or devices are available.' : undefined}
          >
            <SingleSelectCombobox
              value={target ? value : ''}
              onValueChange={setValue}
              disabled={saving || !options?.length}
              placeholder={options || error ? 'Choose an app or device' : 'Loading devices…'}
              options={
                options?.map(item => ({
                  value: item.kind + ':' + item.id,
                  Artwork: item.kind === 'external' ? ExternalDeviceArtwork : undefined,
                  label: item.name,
                  description: item.description,
                  group: item.kind === 'managed' ? 'Virtual devices' : 'External devices'
                })) ?? []
              }
            />
          </FormField>
          <FormField
            layout='vertical'
            label='Shortcut name'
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
              actions={
                options ? null : (
                  <Button
                    type='button'
                    variant='outline'
                    onClick={() => void optionsQuery.refetch()}
                  >
                    Retry
                  </Button>
                )
              }
            />
          )}
          <DialogFooter>
            <Button
              type='button'
              variant='outline'
              disabled={saving}
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <MutationButton
              type='submit'
              disabled={!target || stale}
              pending={saving}
              pendingLabel='Saving…'
            >
              Save shortcut
            </MutationButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
