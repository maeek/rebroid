'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { SettingsField, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { RdpAddressDialog } from './rdp-address-dialog'
import { rdpInfoQuery } from './use-rdp-info'

/** Where the guest answers Remote Desktop, for an administrator. Absent where Rebroid cannot reach the guest. */
export const RdpAddressSection = ({
  hostId,
  uuid,
  current
}: {
  hostId: string
  uuid: string
  /** The host answers, so the address can change. */
  current: boolean
}) => {
  const t = useTranslations('virtualMachines.console.remote')
  const { data: info } = useQuery(rdpInfoQuery(hostId, uuid))
  const [editing, setEditing] = useState(false)
  if (!info || info.state === 'unsupported') return null
  const inUse = () => {
    if (info.storedAddress) return t('address.stored', { address: info.storedAddress })
    if (info.addresses.length > 0) return t('address.found', { address: info.addresses[0] })
    return t('address.none')
  }
  return (
    <SettingsSection
      title={t('remoteDesktop')}
      description={t('address.sectionDescription')}
    >
      <SettingsField
        label={t('address.label')}
        description={inUse()}
      >
        <Button
          type='button'
          variant='secondary'
          disabled={!current}
          onClick={() => setEditing(true)}
        >
          {t('address.change')}
        </Button>
      </SettingsField>
      <RdpAddressDialog
        hostId={hostId}
        uuid={uuid}
        stored={info.storedAddress}
        open={editing}
        onOpenChange={setEditing}
      />
    </SettingsSection>
  )
}
