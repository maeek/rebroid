'use client'

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useFailureText } from '@/hooks/use-failure-text'
import { savedSignInsQuery } from '@/shared/ui/connection-access/saved-sign-ins-query'
import { signInFits, signInLabel } from '@/shared/ui/connection-access/sign-in-draft'
import { SettingsField, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { RdpAddressDialog } from './rdp-address-dialog'
import { chooseRdpSignIn, rdpInfoQuery } from './use-rdp-info'
import type { MachineRdpInfo } from '@rebroid/core/virtual-machines/console'

type MachineProps = { hostId: string; uuid: string }

/** No id is like this. */
const askEachTime = 'ask'

/** Which of the account's saved sign-ins RDP of the machine uses. */
const SignInField = ({ hostId, uuid, info }: MachineProps & { info: MachineRdpInfo }) => {
  const t = useTranslations('virtualMachines.console.remote.signIn')
  const tChoice = useTranslations('signIns.choice')
  const failure = useFailureText()
  const queryClient = useQueryClient()
  const { data } = useQuery(savedSignInsQuery)
  const [pending, setPending] = useState(false)
  const choices = data?.signIns.filter(signIn => signInFits(signIn, 'rdp'))
  const isListed = choices?.some(({ id }) => id === info.signInId)
  const choose = async (value: string) => {
    setPending(true)
    try {
      const chosen = value === askEachTime ? null : value
      await chooseRdpSignIn(queryClient, { hostId, uuid }, info.storedAddress, chosen)
    } catch (error) {
      failure.toast(t('failed'), error)
    } finally {
      setPending(false)
    }
  }
  return (
    <SettingsField
      label={tChoice('label')}
      description={t(info.signInId === null ? 'ask' : 'saved')}
    >
      <Select
        value={info.signInId ?? askEachTime}
        disabled={pending}
        onValueChange={value => void choose(value)}
      >
        <SelectTrigger className='w-full sm:w-64'>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={askEachTime}>{tChoice('ask')}</SelectItem>
          {choices?.map(signIn => (
            <SelectItem
              key={signIn.id}
              value={signIn.id}
            >
              {signInLabel(signIn)}
            </SelectItem>
          ))}
          {info.signInId !== null && !isListed ? (
            <SelectItem value={info.signInId}>{tChoice('saved')}</SelectItem>
          ) : null}
        </SelectContent>
      </Select>
    </SettingsField>
  )
}

/** Where the guest answers RDP. */
const AddressField = ({ hostId, uuid, info, current }: MachineProps & { info: MachineRdpInfo; current: boolean }) => {
  const t = useTranslations('virtualMachines.console.remote.address')
  const [editing, setEditing] = useState(false)
  const inUse = () => {
    if (info.storedAddress) return t('stored', { address: info.storedAddress })
    if (info.addresses.length > 0) return t('found', { address: info.addresses[0] })
    return t('none')
  }
  return (
    <>
      <SettingsField
        label={t('label')}
        description={inUse()}
      >
        <Button
          type='button'
          variant='secondary'
          disabled={!current}
          onClick={() => setEditing(true)}
        >
          {t('change')}
        </Button>
      </SettingsField>
      <RdpAddressDialog
        hostId={hostId}
        uuid={uuid}
        stored={info.storedAddress}
        open={editing}
        onOpenChange={setEditing}
      />
    </>
  )
}

/** How RDP reaches the guest and signs in to it. Absent where Rebroid cannot reach the guest. */
export const RdpSection = ({
  hostId,
  uuid,
  current,
  canSetAddress,
  savesSignIn
}: MachineProps & {
  /** The host answers, so the address can change. */
  current: boolean
  canSetAddress: boolean
  /** Whether the account may use its saved sign-ins here. */
  savesSignIn: boolean
}) => {
  const t = useTranslations('virtualMachines.console.remote')
  const { data: info } = useQuery(rdpInfoQuery(hostId, uuid))
  if (!info || info.state === 'unsupported') return null
  return (
    <SettingsSection
      title={t('rdp')}
      description={t('sectionDescription')}
    >
      {savesSignIn ? (
        <SignInField
          hostId={hostId}
          uuid={uuid}
          info={info}
        />
      ) : null}
      {canSetAddress ? (
        <AddressField
          hostId={hostId}
          uuid={uuid}
          info={info}
          current={current}
        />
      ) : null}
    </SettingsSection>
  )
}
