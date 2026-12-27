'use client'

import { useId } from 'react'
import { remoteDesktopLimits, remoteDesktopProtocols } from '@rebroid/core/contracts/remote-desktop-values'
import { IconBrandWindows, IconScreenShare, IconTerminal2 } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { ChoiceTiles, ChoiceTilesPlaceholder } from '@/components/ui/choice-tiles'
import { FormField } from '@/components/ui/form-field'
import { Input, plainNumberClassName } from '@/components/ui/input'
import { displayNameLength } from '@/shared/model/input-limits'
import { ConnectionAccessFields } from '@/shared/ui/connection-access/connection-access-fields'
import { MachineColorField } from '@/shared/ui/machine-icon/machine-color-picker'
import { draftValues, type RemoteDesktopDraft, type RemoteDesktopField } from './remote-desktop-draft'
import type { ConnectionAccessForm } from '@/shared/ui/connection-access/use-connection-access'

const protocolIcons = { rdp: IconBrandWindows, vnc: IconScreenShare, ssh: IconTerminal2 } as const
const protocolTilesClassName = 'sm:grid-cols-3'

/** Protocol, address, port, name and color. The port follows the protocol and the name the address, until they are typed. */
export const RemoteDesktopFields = ({
  draft,
  onChange,
  invalid,
  access,
  accessInvalid = [],
  disabled = false,
  loading = false
}: {
  draft: RemoteDesktopDraft
  onChange: (part: Partial<RemoteDesktopDraft>) => void
  invalid: readonly RemoteDesktopField[]
  /** The sign-in and the settings. */
  access: Pick<ConnectionAccessForm, 'draft' | 'choices' | 'change'>
  accessInvalid?: ConnectionAccessForm['invalid']
  disabled?: boolean
  loading?: boolean
}) => {
  const t = useTranslations('remoteDesktops')
  const protocolId = useId()
  const values = draftValues(draft)
  const protocols = remoteDesktopProtocols.map(protocol => {
    const Icon = protocolIcons[protocol]
    return {
      value: protocol,
      title: t(`protocol.${protocol}`),
      detail: t(`fields.protocolDetail.${protocol}`),
      leading: <Icon />
    }
  })
  return (
    <div className='grid gap-5'>
      <div className='grid gap-2'>
        <span
          id={protocolId}
          className='text-sm leading-5 font-medium touch:text-base/6'
        >
          {t('fields.protocol')}
        </span>
        {loading ? (
          <ChoiceTilesPlaceholder
            options={protocols}
            className={protocolTilesClassName}
          />
        ) : (
          <ChoiceTiles
            aria-labelledby={protocolId}
            value={values.protocol}
            onValueChange={protocol => onChange({ protocol })}
            options={protocols}
            disabled={disabled}
            className={protocolTilesClassName}
          />
        )}
      </div>
      <div className='grid items-start gap-5 sm:grid-cols-[minmax(0,1fr)_8rem] sm:gap-4'>
        <FormField
          layout='vertical'
          label={t('fields.address')}
          hint={t('fields.addressDescription')}
          error={invalid.includes('host') ? t('fields.addressInvalid') : undefined}
          required
        >
          <Input
            required
            autoComplete='off'
            autoCapitalize='off'
            spellCheck={false}
            inputMode='url'
            maxLength={remoteDesktopLimits.host}
            disabled={disabled}
            value={values.host}
            onChange={event => onChange({ host: event.target.value })}
          />
        </FormField>
        <FormField
          layout='vertical'
          label={t('fields.port')}
          error={invalid.includes('port') ? t('fields.portInvalid') : undefined}
          required
        >
          <Input
            required
            autoComplete='off'
            inputMode='numeric'
            maxLength={5}
            disabled={disabled}
            className={plainNumberClassName}
            value={values.port}
            onChange={event => onChange({ port: event.target.value.trim() })}
          />
        </FormField>
      </div>
      <FormField
        layout='vertical'
        label={t('fields.name')}
        error={invalid.includes('name') ? t('fields.nameInvalid', displayNameLength) : undefined}
        required
      >
        <Input
          required
          autoComplete='off'
          maxLength={displayNameLength.max}
          disabled={disabled}
          value={values.name}
          onChange={event => onChange({ name: event.target.value })}
        />
      </FormField>
      <MachineColorField
        name={values.name}
        value={draft.color}
        disabled={disabled}
        onChange={color => onChange({ color })}
      />
      <ConnectionAccessFields
        access={access}
        invalid={accessInvalid}
        protocol={values.protocol}
        connectionName={values.name}
        disabled={disabled}
      />
    </div>
  )
}
