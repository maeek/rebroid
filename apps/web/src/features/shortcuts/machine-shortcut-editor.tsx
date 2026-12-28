'use client'

import { useState } from 'react'
import { cutText } from '@rebroid/core/text/cut-text'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useFormatter, useTranslations } from 'next-intl'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { useAction } from '@/hooks/use-action'
import { useFailureText } from '@/hooks/use-failure-text'
import { getBff } from '@/lib/http/bff'
import { saveMachineShortcutAction } from '@/server/shortcuts/actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { machineShortcutKey } from '@/shared/model/machine-shortcuts'
import { MachineShortcutIcon } from './machine-shortcut-icon'
import type { MachineShortcut, ShortcutMachines, ShortcutScope } from '@/shared/contracts/workflow-shortcut'

type EditorProps = {
  scope: ShortcutScope
  shortcut?: MachineShortcut
  onSave: (saved: MachineShortcut) => void
  onStale: () => void
}

function MachineShortcutForm({ scope, shortcut, onSave, onStale, close }: EditorProps & { close: () => void }) {
  const t = useTranslations('shortcuts.machineEditor')
  const kindName = useTranslations('shortcuts.kinds')
  const format = useFormatter()
  const failureText = useFailureText()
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
  const { run, pending: saving, failure } = useAction()
  const [stale, setStale] = useState(false)
  const loadError =
    optionsQuery.isError && !optionsQuery.isFetching ? failureText.message(optionsQuery.error, t('loadFailed')) : ''
  const machine = machines?.find(item => machineShortcutKey(item.target) === value)
  const defaultName = cutText(machine?.name ?? '', 60)

  async function save() {
    if (!machine || stale) return
    await run(
      async () => {
        const result = await saveMachineShortcutAction(
          { kind: 'device', name: label.trim() || defaultName, target: machine.target },
          shortcut && { id: shortcut.id, revision: shortcut.revision }
        )
        if (!result.ok && result.error.code === 'conflict') {
          setStale(true)
          onStale()
        }
        onSave(unwrapActionResult(result))
        close()
      },
      { fallback: t('saveFailed') }
    )
  }
  return (
    <DialogForm
      submitLabel={t('save')}
      pendingLabel={t('saving')}
      pending={saving}
      submitDisabled={!machine || stale}
      failure={failure}
      onSubmit={() => void save()}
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
          placeholder={machines || failure || loadError ? t('choose') : t('loading')}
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
        />
      </FormField>
      {unread.length > 0 && !failure && !loadError && (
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
      {loadError && !failure && (
        <Notice
          tone='danger'
          title={loadError}
          retry={{ onRetry: () => void optionsQuery.refetch(), label: t('retry'), variant: 'outline' }}
        />
      )}
    </DialogForm>
  )
}

export function MachineShortcutEditor({
  finalFocus,
  onClose,
  ...form
}: EditorProps & { finalFocus: () => HTMLElement | null; onClose: () => void }) {
  const t = useTranslations('shortcuts.machineEditor')
  const [open, setOpen] = useState(true)
  return (
    <FormDialog
      open={open}
      onOpenChange={setOpen}
      onClosed={onClose}
      finalFocus={finalFocus}
      title={form.shortcut ? t('editTitle') : t('newTitle')}
      description={t('description')}
    >
      <MachineShortcutForm
        {...form}
        close={() => setOpen(false)}
      />
    </FormDialog>
  )
}
