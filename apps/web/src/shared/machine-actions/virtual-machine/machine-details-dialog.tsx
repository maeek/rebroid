'use client'

import { useId, useState } from 'react'
import { machineMetadataLimits } from '@rebroid/core/virtual-machines/limits'
import { useTranslations } from 'next-intl'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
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

type MachineDetailsProps = {
  runner: VirtualMachineActionRunner
  machine: DialogMachine
}

const MachineDetailsForm = ({ runner, machine, close }: MachineDetailsProps & { close: () => void }) => {
  const t = useTranslations('virtualMachines.machine.details')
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
    if (result.ok) close()
    else setFailed(true)
  }

  return (
    <DialogForm
      submitLabel={t('submit')}
      pendingLabel={t('pending')}
      pending={pending}
      submitDisabled={!canSubmit}
      failure={failed ? { message: t('failed') } : null}
      onSubmit={() => void submit()}
    >
      <FormField
        layout='vertical'
        controlId={nameId}
        label={t('name')}
        description={t('nameDescription', { name: machine.name })}
        error={
          errors.displayName ? t('nameTooLong', { max: String(machineMetadataLimits.maxDisplayNameLength) }) : undefined
        }
      >
        <Input
          name='displayName'
          autoComplete='off'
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
          value={draft.note}
          onChange={event => setDraft(current => ({ ...current, note: event.target.value }))}
        />
      </FormField>
    </DialogForm>
  )
}

/**
 * Edits what Rebroid stores about a machine: its name, icon, color, tags and note. It mounts per edit, so the draft starts
 * from the machine as it is then. Only the fields that changed are sent.
 */
export const MachineDetailsDialog = ({ onClosed, ...form }: MachineDetailsProps & { onClosed: () => void }) => {
  const t = useTranslations('virtualMachines.machine.details')
  const [open, setOpen] = useState(true)
  return (
    <FormDialog
      open={open}
      onOpenChange={setOpen}
      onClosed={onClosed}
      size='xl'
      title={t('title')}
      description={t('description')}
    >
      <MachineDetailsForm
        {...form}
        close={() => setOpen(false)}
      />
    </FormDialog>
  )
}
