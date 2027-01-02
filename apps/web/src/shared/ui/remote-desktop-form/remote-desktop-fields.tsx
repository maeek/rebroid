'use client'

import { useId, type ReactNode } from 'react'
import { localHostId } from '@rebroid/core/contracts/host-values'
import { remoteDesktopLimits, remoteDesktopProtocols } from '@rebroid/core/contracts/remote-desktop-values'
import { useTranslations } from 'next-intl'
import { ChoiceTiles } from '@/components/ui/choice-tiles'
import { FormField } from '@/components/ui/form-field'
import { Input, plainNumberClassName } from '@/components/ui/input'
import { displayNameLength } from '@/shared/model/input-limits'
import { ConnectionAccessFields } from '@/shared/ui/connection-access/connection-access-fields'
import { MachineColorField } from '@/shared/ui/machine-icon/machine-color-picker'
import { ConnectsFromField } from './connects-from-field'
import { protocolIcons } from './protocol-icons'
import {
  draftValues,
  readDraft,
  type MachineLink,
  type RemoteDesktopDraft,
  type RemoteDesktopField
} from './remote-desktop-draft'
import type { RemoteDesktopHost } from '@/shared/contracts/remote-desktops'
import type { ConnectionAccessForm } from '@/shared/ui/connection-access/use-connection-access'

/** What an empty address does for a connection of a virtual machine, and why one cannot be entered. */
const useLinkedAddressTexts = (link: MachineLink | undefined) => {
  const t = useTranslations('remoteDesktops.fields.linked')
  const { reach } = link ?? {}
  if (!link || !reach) return []
  const found = () => {
    if (reach.foundAddresses === 'available') return t('addressFound')
    if (reach.foundAddresses === 'agent-update-needed') return t('addressAgentOutdated')
    return t(link.hostKind === 'ssh' ? 'addressSshHost' : 'addressNotFound')
  }
  const typed = () => {
    if (!reach.typedAddresses) return [t('addressNoRelay')]
    return link.mayType ? [] : [t('addressNoPermission')]
  }
  return [found(), ...typed()]
}

/**
 * Protocol, address, port, where it connects from, name and color. The port follows the protocol and the name the address, until they are
 * typed. One that is linked to a virtual machine has the machine's color, and may leave the address to its host.
 */
export const RemoteDesktopFields = ({
  draft,
  onChange,
  invalid,
  access,
  accessInvalid = [],
  link,
  hosts = [],
  addressAction,
  protocolChosen = false,
  disabled = false
}: {
  draft: RemoteDesktopDraft
  onChange: (part: Partial<RemoteDesktopDraft>) => void
  invalid: readonly RemoteDesktopField[]
  /** The sign-in and the settings. */
  access: Pick<ConnectionAccessForm, 'draft' | 'choices' | 'change'>
  accessInvalid?: ConnectionAccessForm['invalid']
  /** The virtual machine that the connection belongs to. */
  link?: MachineLink
  /** Where it can connect from. */
  hosts?: readonly RemoteDesktopHost[] | undefined
  /** Beside the label of the address, such as another way to say which computer it is. */
  addressAction?: ReactNode
  /** The page is for one protocol, so the form does not ask for it. */
  protocolChosen?: boolean
  disabled?: boolean
}) => {
  const t = useTranslations('remoteDesktops')
  const protocolId = useId()
  const values = draftValues(draft, link)
  const { ownRdp } = readDraft(draft, link)
  const linkedTexts = useLinkedAddressTexts(link)
  /** Someone else entered the address, and only who may enter one can point it elsewhere. */
  const fixedTarget = Boolean(link?.connection?.host) && !link?.mayType
  const mayType = !link || (link.mayType && link.reach?.typedAddresses !== false)
  const addressRequired = !link || (link.reach !== undefined && link.reach.foundAddresses !== 'available')
  const agent = hosts.find(({ id }) => id === draft.hostId && id !== localHostId)?.name
  const addressHint = agent ? t('fields.addressDescriptionAgent', { agent }) : t('fields.addressDescription')
  const addressError = () => {
    if (!invalid.includes('host')) return undefined
    // The hint says why. Only a wrong or missing address needs a text of its own.
    return mayType ? t('fields.addressInvalid') : t('fields.linked.addressUnusable')
  }
  const portError = () => {
    if (!invalid.includes('port')) return undefined
    return t(ownRdp ? 'fields.linked.ownRdp' : 'fields.portInvalid')
  }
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
      {protocolChosen ? null : (
        <div className='grid gap-2'>
          <span
            id={protocolId}
            className='text-sm leading-5 font-medium touch:text-base/6'
          >
            {t('fields.protocol')}
          </span>
          <ChoiceTiles
            aria-labelledby={protocolId}
            value={values.protocol}
            onValueChange={protocol => onChange({ protocol })}
            options={protocols}
            disabled={disabled || fixedTarget}
            className='sm:grid-cols-3'
          />
        </div>
      )}
      <div className='grid items-start gap-5 sm:grid-cols-[minmax(0,1fr)_8rem] sm:gap-4'>
        <FormField
          layout='vertical'
          label={t('fields.address')}
          labelAction={addressAction}
          hint={linkedTexts.join(' ') || addressHint}
          error={addressError()}
          required={addressRequired}
        >
          <Input
            required={addressRequired}
            autoComplete='off'
            autoCapitalize='off'
            spellCheck={false}
            inputMode='url'
            maxLength={remoteDesktopLimits.host}
            // One that cannot be used any more can still be taken out.
            disabled={disabled || fixedTarget || (!mayType && values.host === '')}
            value={values.host}
            onChange={event => onChange({ host: event.target.value })}
          />
        </FormField>
        <FormField
          layout='vertical'
          label={t('fields.port')}
          error={portError()}
          required
        >
          <Input
            required
            autoComplete='off'
            inputMode='numeric'
            maxLength={5}
            disabled={disabled || fixedTarget}
            className={plainNumberClassName}
            value={values.port}
            onChange={event => onChange({ port: event.target.value.trim() })}
          />
        </FormField>
      </div>
      {link ? null : (
        <ConnectsFromField
          hosts={hosts}
          hostId={draft.hostId}
          disabled={disabled}
          onChange={hostId => onChange({ hostId })}
        />
      )}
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
      {link ? null : (
        <MachineColorField
          name={values.name}
          value={draft.color}
          disabled={disabled}
          onChange={color => onChange({ color })}
        />
      )}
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
