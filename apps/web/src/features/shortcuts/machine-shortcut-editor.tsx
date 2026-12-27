'use client'

import { useState } from 'react'
import { cutText } from '@rebroid/core/text/cut-text'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useFormatter, useTranslations } from 'next-intl'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { useFailureText } from '@/hooks/use-failure-text'
import { getBff } from '@/lib/http/bff'
import { saveMachineShortcutAction } from '@/server/shortcuts/actions'
import { ActionResultError } from '@/shared/actions/action-result'
import { machineShortcutKey } from '@/shared/model/machine-shortcuts'
import { MachineShortcutIcon } from './machine-shortcut-icon'
import type { MachineShortcut, ShortcutMachines, ShortcutScope } from '@/shared/contracts/workflow-shortcut'

type Props = {
  scope: ShortcutScope
  shortcut?: MachineShortcut
  finalFocus: () => HTMLElement | null
  onClose: () => void
  onSave: (saved: MachineShortcut) => void
  onStale: () => void
}

export function MachineShortcutEditor({ scope, shortcut, finalFocus, onClose, onSave, onStale }: Props) {
  const t = useTranslations('shortcuts.machineEditor')
  const kindName = useTranslations('shortcuts.kinds')
  const format = useFormatter()
  const failureText = useFailureText()
  const [open, setOpen] = useState(true)
  const optionsQuery = useQuery({
    queryKey: ['shortcut-options', 'machine', scope],
    queryFn: ({ signal }) =>
      getBff<ShortcutMachines>(
        '/api/bff/shortcuts/options?' + new URLSearchParams({ kind: 'machine', scope }).toString(),
        signal
      ),
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
    retry: false
  })
  const machines = optionsQuery.data?.machines
  const unread = optionsQuery.data?.unread ?? []
  const [value, setValue] = useState(shortcut ? machineShortcutKey(shortcut.target) : '')
  const [label, setLabel] = useState(shortcut?.name ?? '')
  const [saveError, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [stale, setStale] = useState(false)
  const loadError =
    optionsQuery.isError && !optionsQuery.isFetching ? failureText.message(optionsQuery.error, t('loadFailed')) : ''
  const error = saveError || loadError
  const machine = machines?.find(item => machineShortcutKey(item.target) === value)
  const defaultName = cutText(machine?.name ?? '', 60)
  async function save() {
    if (!machine || saving || stale) return
    setSaving(true)
    setError('')
    try {
      const result = await saveMachineShortcutAction(
        { kind: 'device', name: label.trim() || defaultName, target: machine.target },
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
            hint={machines?.length === 0 && !unread.length ? t('noTargets') : undefined}
          >
            <SingleSelectCombobox
              value={machine ? value : ''}
              onValueChange={setValue}
              disabled={saving || !machines?.length}
              placeholder={machines || error ? t('choose') : t('loading')}
              options={
                machines?.map(({ target, name, description, picture }) => ({
                  value: machineShortcutKey(target),
                  Artwork: () => (
                    <MachineShortcutIcon
                      kind={target.kind}
                      name={name}
                      picture={picture}
                    />
                  ),
                  label: name,
                  description,
                  group: kindName(target.kind)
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
          {unread.length > 0 && !error && (
            <Notice
              tone='warning'
              title={t('incomplete')}
              description={t('unread', { kinds: format.list(unread.map(kind => kindName(kind))) })}
              retry={{
                onRetry: () => void optionsQuery.refetch(),
                pending: optionsQuery.isFetching,
                label: t('retry'),
                variant: 'outline'
              }}
            />
          )}
          {error && (
            <Notice
              tone='danger'
              title={error}
              retry={
                saveError
                  ? undefined
                  : { onRetry: () => void optionsQuery.refetch(), label: t('retry'), variant: 'outline' }
              }
            />
          )}
          <DialogActions
            cancelVariant='outline'
            onCancel={() => setOpen(false)}
            disabled={!machine || stale}
            pending={saving}
            pendingLabel={t('saving')}
            submitLabel={t('save')}
          />
        </form>
      </DialogContent>
    </Dialog>
  )
}
