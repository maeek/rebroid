'use client'

import { useRef, useState, type AriaAttributes, type ClipboardEvent, type RefObject } from 'react'
import { IconPlus, IconX } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { RowActionButton } from '@/components/ui/row-actions'
import { Skeleton } from '@/components/ui/skeleton'
import { useAction } from '@/hooks/use-action'
import {
  allowingEntry,
  canListCommand,
  commandLines,
  commandListLimits,
  defaultAccessRules
} from '@/shared/model/settings/access-rules'
import { SettingsItem } from '@/shared/ui/settings/settings-layout'

export type CommandListName = 'androidCommands' | 'containerCommands'

/** As many commands as the row shows before it only counts the rest. */
const shownCommands = 16

const sorted = (commands: readonly string[]) => [...new Set(commands)].sort((a, b) => a.localeCompare(b, 'en'))

/** The field for one command with its button. A `FormField` gives it the id and the descriptions. */
const CommandInput = ({
  inputRef,
  placeholder,
  value,
  addable,
  onChange,
  onPaste,
  onAdd,
  ...field
}: {
  inputRef: RefObject<HTMLInputElement | null>
  placeholder: string
  value: string
  addable: boolean
  onChange: (value: string) => void
  onPaste: (event: ClipboardEvent<HTMLInputElement>) => void
  onAdd: () => void
  id?: string
  'aria-describedby'?: string
  'aria-invalid'?: AriaAttributes['aria-invalid']
}) => {
  const t = useTranslations('settingsAssistants.shell')
  return (
    <div className='flex w-full min-w-0 gap-2'>
      <Input
        {...field}
        ref={inputRef}
        className='min-w-0 flex-1 font-mono'
        placeholder={placeholder}
        autoComplete='off'
        autoCapitalize='none'
        autoCorrect='off'
        spellCheck={false}
        value={value}
        onChange={event => onChange(event.target.value)}
        onPaste={onPaste}
        onKeyDown={event => {
          // An empty field lets Enter save the dialog.
          if (event.key !== 'Enter' || event.nativeEvent.isComposing || !value.trim()) return
          event.preventDefault()
          onAdd()
        }}
      />
      <Button
        type='button'
        variant='secondary'
        disabled={!addable}
        onClick={() => {
          onAdd()
          inputRef.current?.focus()
        }}
      >
        <IconPlus aria-hidden />
        {t('add')}
      </Button>
    </div>
  )
}

const CommandListForm = ({
  list,
  saved,
  onSave,
  onSaved
}: {
  list: CommandListName
  saved: readonly string[]
  onSave: (commands: string[]) => Promise<void>
  onSaved: () => void
}) => {
  const t = useTranslations('settingsAssistants.shell')
  const [commands, setCommands] = useState(() => sorted(saved))
  const [text, setText] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const { run, pending, failure } = useAction()

  const typed = commandLines(text).join(' ')
  const allowedBy = typed ? allowingEntry(typed, commands) : undefined
  const full = commands.length >= commandListLimits.entries
  const valid = canListCommand(typed)
  const addable = valid && !full && allowedBy === undefined

  let error: string | undefined
  if (typed && !valid) error = t('invalid', { max: commandListLimits.length })
  else if (typed && full && allowedBy === undefined) error = t('full', { max: commandListLimits.entries })

  const verdict = () => {
    if (!typed) return t(`${list}Hint`)
    if (allowedBy !== undefined) return t('alreadyAllowed', { command: allowedBy })
    return addable ? t('willAllow', { command: typed }) : undefined
  }
  /** The list with what is still in the field, which a person who saves right away means to be in it. */
  const complete = addable ? sorted([...commands, typed]) : commands

  const add = () => {
    if (!addable) return
    setCommands(complete)
    setText('')
  }
  /** Several lines are added at once. When one cannot be, none is, and the field shows which. */
  const paste = (event: ClipboardEvent<HTMLInputElement>) => {
    const lines = commandLines(event.clipboardData.getData('text'))
    if (lines.length < 2) return
    event.preventDefault()
    const next = sorted([...commands, ...lines])
    const refused = lines.find(line => !canListCommand(line))
    if (refused !== undefined || next.length > commandListLimits.entries) return setText(refused ?? lines[0])
    setCommands(next)
    setText('')
  }

  const defaults = sorted(defaultAccessRules[list])
  return (
    <DialogForm
      submitLabel={t('save')}
      pendingLabel={t('saving')}
      submitDisabled={error !== undefined}
      pending={pending}
      failure={failure}
      failureTitle={t('saveFailed')}
      leading={
        <Button
          type='button'
          variant='ghost'
          disabled={pending || defaults.join('\n') === commands.join('\n')}
          onClick={() => setCommands(defaults)}
        >
          {t('restoreDefaults')}
        </Button>
      }
      onSubmit={() =>
        void run(async () => {
          await onSave(complete)
          onSaved()
        })
      }
    >
      <FormField
        layout='vertical'
        label={t('command')}
        error={error}
        hint={error ? undefined : <span aria-live='polite'>{verdict()}</span>}
      >
        <CommandInput
          inputRef={input}
          placeholder={t(`${list}Example`)}
          value={text}
          addable={addable}
          onChange={setText}
          onPaste={paste}
          onAdd={add}
        />
      </FormField>
      {commands.length > 0 ? (
        <ul
          aria-label={t(list)}
          className='scrollbar-thin grid max-h-[45dvh] min-w-0 content-start gap-x-6 overflow-y-auto sm:grid-cols-2'
        >
          {commands.map(command => (
            <li
              key={command}
              className='flex min-h-9 min-w-0 items-center justify-between gap-2 border-b border-surface-border/45'
            >
              <span className='min-w-0 font-mono text-sm [overflow-wrap:anywhere]'>{command}</span>
              <RowActionButton
                label={t('remove', { command })}
                className='text-foreground-muted'
                onClick={event => {
                  // Not to the field while there is another command: on a phone that opens the keyboard each time.
                  const row = event.currentTarget.closest('li')
                  const beside = row?.nextElementSibling ?? row?.previousElementSibling
                  const target = beside?.querySelector('button') ?? input.current
                  target?.focus()
                  setCommands(commands.filter(one => one !== command))
                }}
              >
                <IconX aria-hidden />
              </RowActionButton>
            </li>
          ))}
        </ul>
      ) : (
        <p className='text-sm text-foreground-muted'>{t('empty')}</p>
      )}
    </DialogForm>
  )
}

/** The commands that may run on one kind of machine, and the dialog that changes them. It saves by itself. */
export const CommandListField = ({
  list,
  commands,
  loading,
  onSave,
  className
}: {
  list: CommandListName
  commands: readonly string[]
  loading: boolean
  onSave: (commands: string[]) => Promise<void>
  className?: string
}) => {
  const t = useTranslations('settingsAssistants.shell')
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const more = commands.length - shownCommands

  const summary = () => {
    if (loading) return <Skeleton className='mt-1 h-6 w-full max-w-xl' />
    if (commands.length === 0) return t('empty')
    return (
      <ul className='mt-1 flex min-w-0 flex-wrap items-center gap-1.5'>
        {sorted(commands)
          .slice(0, shownCommands)
          .map(command => (
            <li
              key={command}
              className='max-w-full truncate rounded-full bg-surface-band px-2.5 py-0.5 font-mono text-xs text-foreground'
            >
              {command}
            </li>
          ))}
        {more > 0 ? <li className='text-xs'>{t('more', { count: more })}</li> : null}
      </ul>
    )
  }

  return (
    <SettingsItem
      title={t(list)}
      description={summary()}
      className={className}
    >
      <Button
        ref={trigger}
        type='button'
        variant='secondary'
        aria-haspopup='dialog'
        aria-label={t('editList', { list: t(list) })}
        disabled={loading}
        onClick={() => setOpen(true)}
      >
        {t('edit')}
      </Button>
      <FormDialog
        open={open}
        onOpenChange={setOpen}
        title={t(`${list}Title`)}
        description={t('dialogDescription')}
        size='2xl'
        finalFocus={trigger}
      >
        <CommandListForm
          list={list}
          saved={commands}
          onSave={onSave}
          onSaved={() => setOpen(false)}
        />
      </FormDialog>
    </SettingsItem>
  )
}
