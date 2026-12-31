'use client'

import { useEffect, useId, useMemo } from 'react'
import { IconLink, IconLinkOff } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { hostResourceKey } from '@/shared/model/virtual-machines/host-resource-key'
import type { ConnectableMachine } from '@/shared/contracts/virtual-machines'

const shortcutClassName = 'h-auto gap-1 p-0 text-xs [&_svg]:size-3.5'

/** Beside the address: a virtual machine of the account's own is the other way to say which computer it is. */
export const LinkMachineButton = ({ disabled, onClick }: { disabled: boolean; onClick: () => void }) => {
  const t = useTranslations('remoteDesktops.new.link')
  return (
    <Button
      type='button'
      variant='link'
      size='sm'
      className={shortcutClassName}
      disabled={disabled}
      onClick={onClick}
    >
      <IconLink aria-hidden />
      {t('action')}
    </Button>
  )
}

/** The virtual machine that a new connection is linked to. It takes the focus of the button that it came from. */
export const LinkedMachineField = ({
  machines,
  value,
  error,
  disabled,
  onChange,
  onUnlink
}: {
  machines: ConnectableMachine[]
  /** The key of the machine, or an empty text until one is chosen. */
  value: string
  error?: string
  disabled: boolean
  onChange: (key: string) => void
  onUnlink: () => void
}) => {
  const t = useTranslations('remoteDesktops.new.link')
  const id = useId()
  useEffect(() => document.getElementById(id)?.focus(), [id])
  const options = useMemo(() => {
    // The host only helps to tell machines apart when there is more than one.
    const severalHosts = new Set(machines.map(({ hostId }) => hostId)).size > 1
    return machines.map(machine => ({
      value: hostResourceKey(machine),
      label: machine.name,
      description: severalHosts ? machine.hostName : undefined
    }))
  }, [machines])
  return (
    <FormField
      layout='vertical'
      controlId={id}
      label={t('machine')}
      hint={t('hint')}
      error={error}
      required
      labelAction={
        <Button
          type='button'
          variant='link'
          size='sm'
          className={shortcutClassName}
          disabled={disabled}
          onClick={onUnlink}
        >
          <IconLinkOff aria-hidden />
          {t('remove')}
        </Button>
      }
    >
      <SingleSelectCombobox
        options={options}
        value={value}
        placeholder={t('choose')}
        disabled={disabled}
        onValueChange={onChange}
      />
    </FormField>
  )
}
