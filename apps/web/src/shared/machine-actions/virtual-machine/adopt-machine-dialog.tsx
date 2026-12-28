'use client'

import { useId, useState } from 'react'
import { machineColorOf } from '@rebroid/core/machines/colors'
import { useTranslations } from 'next-intl'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { MachineColorField } from '@/shared/ui/machine-icon/machine-color-picker'
import { MachineIconPicker } from '@/shared/ui/machine-icon/machine-icon-picker'
import type { AdoptDetails, MachineOwnership } from './use-machine-ownership'
import type { VirtualMachineSummary } from '@/shared/contracts/virtual-machines'
import type { VirtualMachineAccount } from '@/shared/contracts/virtual-machines-admin'

type AdoptDialogMode = 'adopt' | 'transfer'

type DialogMachine = Pick<
  VirtualMachineSummary,
  'hostId' | 'uuid' | 'name' | 'displayName' | 'icon' | 'color' | 'ownerUserId'
>

type AdoptMachineProps = {
  machine: DialogMachine
  mode: AdoptDialogMode
  accounts: readonly VirtualMachineAccount[]
  ownership: MachineOwnership
}

const AdoptMachineForm = ({ machine, mode, accounts, ownership, close }: AdoptMachineProps & { close: () => void }) => {
  const t = useTranslations('virtualMachines.admin')
  const iconLabelId = useId()
  const candidates = accounts.filter(account => account.canOwn)
  const [ownerUserId, setOwnerUserId] = useState(machine.ownerUserId ?? '')
  const [displayName, setDisplayName] = useState(machine.displayName ?? machine.name)
  const [icon, setIcon] = useState(machine.icon)
  const [color, setColor] = useState(() => machineColorOf(machine.color))
  const [failed, setFailed] = useState(false)
  const pending = ownership.pending(machine)
  const adopting = mode === 'adopt'
  const trimmed = displayName.trim()
  const nameValid = !adopting || (trimmed.length > 0 && trimmed.length <= 64)
  const changedOwner = ownerUserId !== (machine.ownerUserId ?? '')
  const canSubmit = ownerUserId !== '' && nameValid && (adopting || changedOwner) && !pending

  const submit = async () => {
    if (!canSubmit) return
    setFailed(false)
    const result = adopting
      ? await ownership.adopt(machine, {
          ownerUserId,
          // A name left as the libvirt name stores nothing, so a later rename in libvirt still shows.
          displayName: trimmed === machine.name ? null : trimmed,
          icon,
          color
        } satisfies AdoptDetails)
      : await ownership.assign(machine, ownerUserId)
    if (result.ok) close()
    else setFailed(true)
  }

  return (
    <DialogForm
      browserValidation
      submitLabel={t(adopting ? 'adopt.submitAdopt' : 'adopt.submitTransfer')}
      pendingLabel={t(adopting ? 'adopt.pendingAdopt' : 'adopt.pendingTransfer')}
      pending={pending}
      submitDisabled={!canSubmit}
      failure={failed ? { message: t(adopting ? 'failure.adopt' : 'failure.assign') } : null}
      onSubmit={() => void submit()}
    >
      <FormField
        layout='vertical'
        label={t('adopt.owner')}
        description={t('adopt.ownerDescription')}
        required
      >
        <Select
          value={ownerUserId}
          disabled={pending || candidates.length === 0}
          onValueChange={setOwnerUserId}
        >
          <SelectTrigger className='w-full'>
            <SelectValue placeholder={candidates.length === 0 ? t('adopt.ownerEmpty') : t('adopt.ownerPlaceholder')} />
          </SelectTrigger>
          <SelectContent>
            {candidates.map(account => (
              <SelectItem
                key={account.id}
                value={account.id}
              >
                {account.name === account.username ? account.name : `${account.name} (${account.username})`}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormField>
      {adopting ? (
        <>
          <FormField
            layout='vertical'
            label={t('adopt.displayName')}
            description={t('adopt.displayNameDescription')}
            required
          >
            <Input
              name='displayName'
              required
              maxLength={64}
              autoComplete='off'
              value={displayName}
              onFocus={event => event.currentTarget.select()}
              onChange={event => setDisplayName(event.target.value)}
            />
          </FormField>
          <div className='grid gap-2'>
            <span
              id={iconLabelId}
              className='text-sm font-medium'
            >
              {t('adopt.icon')}
            </span>
            <MachineIconPicker
              aria-labelledby={iconLabelId}
              value={icon}
              disabled={pending}
              onChange={setIcon}
            />
          </div>
          <MachineColorField
            name={trimmed || machine.name}
            value={color}
            disabled={pending}
            onChange={setColor}
          />
        </>
      ) : null}
    </DialogForm>
  )
}

/**
 * Adopt picks the owner, display name, icon and color of an unowned machine; transfer changes only the owner. It mounts
 * per machine, so the draft starts from what that machine has.
 */
export const AdoptMachineDialog = ({ onClosed, ...form }: AdoptMachineProps & { onClosed: () => void }) => {
  const t = useTranslations('virtualMachines.admin')
  const [open, setOpen] = useState(true)
  const adopting = form.mode === 'adopt'
  return (
    <FormDialog
      open={open}
      onOpenChange={setOpen}
      onClosed={onClosed}
      size='xl'
      title={t(adopting ? 'adopt.adoptTitle' : 'adopt.transferTitle', { name: form.machine.name })}
      description={t(adopting ? 'adopt.adoptDescription' : 'adopt.transferDescription')}
    >
      <AdoptMachineForm
        {...form}
        close={() => setOpen(false)}
      />
    </FormDialog>
  )
}
