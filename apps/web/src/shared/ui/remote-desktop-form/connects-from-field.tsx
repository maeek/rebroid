'use client'

import { localHostId } from '@rebroid/core/contracts/host-values'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { HostSelect } from '@/shared/ui/host-field'
import type { RemoteDesktopHost } from '@/shared/contracts/remote-desktops'

/** Chooses the server that connects to the address. Without an agent there is nothing to choose, so it is not there. */
export const ConnectsFromField = ({
  hosts,
  hostId,
  disabled,
  onChange
}: {
  hosts: readonly RemoteDesktopHost[]
  hostId: string | null
  disabled: boolean
  onChange: (hostId: string) => void
}) => {
  const t = useTranslations('remoteDesktops.connectsFrom')
  const tHosts = useTranslations('platform.hosts')
  const choices = hosts.map(({ id, name, state }) => ({
    id,
    name: name ?? (id === localHostId ? tHosts('local') : t('removedAgent')),
    connected: state === 'ready',
    unavailable: state === 'ready' || state === 'away' ? undefined : t(`short.${state}`)
  }))
  const chosen = choices.find(({ id }) => id === hostId)
  if (!chosen || !choices.some(({ id }) => id !== localHostId)) return null
  return (
    <FormField
      layout='vertical'
      label={t('label')}
      hint={t('description')}
    >
      <HostSelect
        hosts={choices}
        chosen={chosen}
        className='w-full'
        disabled={disabled}
        onHostChange={onChange}
      />
    </FormField>
  )
}
