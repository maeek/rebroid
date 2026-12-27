'use client'

import { useId, useRef, useState } from 'react'
import { machineColorOf } from '@rebroid/core/machines/colors'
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import { MachineColorField } from '@/shared/ui/machine-icon/machine-color-picker'
import { MachineIconPicker } from '@/shared/ui/machine-icon/machine-icon-picker'
import type { AdoptDetails, MachineOwnership } from './use-machine-ownership'
import type { VirtualMachineSummary } from '@/shared/contracts/virtual-machines'
import type { VirtualMachineAccount } from '@/shared/contracts/virtual-machines-admin'

export type AdoptDialogMode = 'adopt' | 'transfer'

type DialogMachine = Pick<
  VirtualMachineSummary,
  'hostId' | 'uuid' | 'name' | 'displayName' | 'icon' | 'color' | 'ownerUserId'
>

/** The dialog's content area: the drawer has no padding of its own and scrolls inside. */
const Body = ({ children }: { children: React.ReactNode }) => {
  const mode = useResponsiveDialogMode()
  return <div className={cn('grid gap-4', mode === 'drawer' && 'min-h-0 overflow-y-auto px-5 pb-5')}>{children}</div>
}

/**
 * Adopt picks the owner, display name, icon and color of an unowned machine; transfer changes only the owner. It mounts
 * per machine, so the draft starts from what that machine has.
 */
export const AdoptMachineDialog = ({
  machine,
  mode,
  accounts,
  ownership,
  onClosed
}: {
  machine: DialogMachine
  mode: AdoptDialogMode
  accounts: readonly VirtualMachineAccount[]
  ownership: MachineOwnership
  onClosed: () => void
}) => {
  const t = useTranslations('virtualMachines.admin')
  const [open, setOpen] = useState(true)
  const nameRef = useRef<HTMLInputElement>(null)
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
              {t(adopting ? 'adopt.adoptTitle' : 'adopt.transferTitle', { name: machine.name })}
            </ResponsiveDialogTitle>
            <ResponsiveDialogDescription>
              {t(adopting ? 'adopt.adoptDescription' : 'adopt.transferDescription')}
            </ResponsiveDialogDescription>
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
                  <SelectValue
                    placeholder={candidates.length === 0 ? t('adopt.ownerEmpty') : t('adopt.ownerPlaceholder')}
                  />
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
                    ref={nameRef}
                    name='displayName'
                    required
                    maxLength={64}
                    autoComplete='off'
                    disabled={pending}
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
            {failed ? (
              <Notice
                tone='danger'
                title={t(adopting ? 'failure.adopt' : 'failure.assign')}
              />
            ) : null}
            <DialogActions
              onCancel={() => setOpen(false)}
              cancelDisabled={pending}
              disabled={!canSubmit}
              pending={pending}
              pendingLabel={t(adopting ? 'adopt.pendingAdopt' : 'adopt.pendingTransfer')}
              submitLabel={t(adopting ? 'adopt.submitAdopt' : 'adopt.submitTransfer')}
            />
          </form>
        </Body>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
