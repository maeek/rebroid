'use client'

import { useId, useState, type ReactNode } from 'react'
import { machineMetadataLimits } from '@rebroid/core/virtual-machines/limits'
import { useTranslations } from 'next-intl'
import { DialogHeader } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle,
  useResponsiveDialogMode
} from '@/components/ui/responsive-dialog'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { MachineColorField } from '@/shared/ui/machine-icon/machine-color-picker'
import { MachineIconPicker } from '@/shared/ui/machine-icon/machine-icon-picker'
import { changedDetails, draftFromMachine, validateDraft } from './machine-details-draft'
import { MachineTagsInput } from './machine-tags-input'
import type { VirtualMachineActionRunner } from '@/hooks/use-virtual-machine-action-runner'
import type { VirtualMachineSummary } from '@/shared/contracts/virtual-machines'

type DialogMachine = Pick<
  VirtualMachineSummary,
  'hostId' | 'uuid' | 'name' | 'displayName' | 'icon' | 'color' | 'tags' | 'note'
>

/** The dialog's content area: the drawer has no padding of its own and scrolls inside. */
const Body = ({ children }: { children: ReactNode }) => {
  const mode = useResponsiveDialogMode()
  return <div className={cn('grid gap-4', mode === 'drawer' && 'min-h-0 overflow-y-auto px-5 pb-5')}>{children}</div>
}

/**
 * Edits what Rebroid stores about a machine: its name, icon, color, tags and note. It mounts per edit, so the draft starts
 * from the machine as it is then. Only the fields that changed are sent.
 */
export const MachineDetailsDialog = ({
  runner,
  machine,
  onClosed
}: {
  runner: VirtualMachineActionRunner
  machine: DialogMachine
  onClosed: () => void
}) => {
  const t = useTranslations('virtualMachines.machine.details')
  const [open, setOpen] = useState(true)
  const [draft, setDraft] = useState(() => draftFromMachine(machine))
  const [failed, setFailed] = useState(false)
  const nameId = useId()
  const iconLabelId = useId()
  const tagsId = useId()
  const noteId = useId()
  const pending = runner.pending(machine) === 'details'
  const errors = validateDraft(draft)
  const changes = changedDetails(machine, draft)
  const canSubmit = Object.keys(changes).length > 0 && Object.keys(errors).length === 0 && !pending

  const submit = async () => {
    if (!canSubmit) return
    setFailed(false)
    const result = await runner.updateDetails(machine, changes)
    if (result.ok) setOpen(false)
    else setFailed(true)
  }

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={next => {
        if (!pending) setOpen(next)
      }}
      onOpenChangeComplete={next => {
        if (!next) onClosed()
      }}
    >
      <ResponsiveDialogContent
        dialogClassName='sm:max-w-xl'
        drawerClassName='max-h-[88dvh]'
      >
        <Body>
          <DialogHeader>
            <ResponsiveDialogTitle className='min-w-0 pe-8 [overflow-wrap:anywhere]'>
              {t('title')}
            </ResponsiveDialogTitle>
            <ResponsiveDialogDescription>{t('description')}</ResponsiveDialogDescription>
          </DialogHeader>
          <form
            className='grid gap-4'
            onSubmit={event => {
              event.preventDefault()
              void submit()
            }}
          >
            <FormField
              layout='vertical'
              controlId={nameId}
              label={t('name')}
              description={t('nameDescription', { name: machine.name })}
              error={
                errors.displayName
                  ? t('nameTooLong', { max: String(machineMetadataLimits.maxDisplayNameLength) })
                  : undefined
              }
            >
              <Input
                name='displayName'
                autoComplete='off'
                disabled={pending}
                value={draft.displayName}
                placeholder={machine.name}
                onFocus={event => event.currentTarget.select()}
                onChange={event => setDraft(current => ({ ...current, displayName: event.target.value }))}
              />
            </FormField>
            <div className='grid gap-2'>
              <span
                id={iconLabelId}
                className='text-sm font-medium'
              >
                {t('icon')}
              </span>
              <MachineIconPicker
                aria-labelledby={iconLabelId}
                value={draft.icon}
                disabled={pending}
                onChange={icon => setDraft(current => ({ ...current, icon }))}
              />
            </div>
            <MachineColorField
              name={draft.displayName.trim() || machine.name}
              value={draft.color}
              disabled={pending}
              onChange={color => setDraft(current => ({ ...current, color }))}
            />
            <FormField
              layout='vertical'
              controlId={tagsId}
              label={t('tags')}
              description={t('tagsDescription', {
                count: String(machineMetadataLimits.maxTags),
                length: String(machineMetadataLimits.maxTagLength)
              })}
              error={errors.tags ? t('tagProblem.tooMany') : undefined}
            >
              <MachineTagsInput
                id={tagsId}
                value={draft.tags}
                disabled={pending}
                onChange={tags => setDraft(current => ({ ...current, tags }))}
              />
            </FormField>
            <FormField
              layout='vertical'
              controlId={noteId}
              label={t('note')}
              error={errors.note ? t('noteTooLong', { max: String(machineMetadataLimits.maxNoteLength) }) : undefined}
              hint={t('noteCount', {
                count: String(draft.note.length),
                max: String(machineMetadataLimits.maxNoteLength)
              })}
            >
              <Textarea
                name='note'
                rows={4}
                disabled={pending}
                value={draft.note}
                onChange={event => setDraft(current => ({ ...current, note: event.target.value }))}
              />
            </FormField>
            {failed ? (
              <Notice
                tone='danger'
                title={t('failed')}
              />
            ) : null}
            <DialogActions
              onCancel={() => setOpen(false)}
              cancelDisabled={pending}
              disabled={!canSubmit}
              pending={pending}
              pendingLabel={t('pending')}
              submitLabel={t('submit')}
            />
          </form>
        </Body>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
