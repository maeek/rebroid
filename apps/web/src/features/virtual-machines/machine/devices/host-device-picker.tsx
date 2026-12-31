'use client'

import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { getBff } from '@/lib/http/bff'
import { virtualMachineRoute } from '@/shared/model/machines/virtual-machine-links'
import { SettingsSection, SettingsBlock } from '@/shared/ui/settings/settings-layout'
import type { MachineHostDevice } from '@/shared/contracts/virtual-machines'

export const HostDevicePicker = ({
  hostId,
  uuid,
  xml,
  disabled,
  onChange
}: {
  hostId: string
  uuid: string
  xml: string
  disabled: boolean
  onChange: (xml: string) => void
}) => {
  const t = useTranslations('virtualMachines.machine.devices.detail')
  const query = useQuery({
    queryKey: ['virtual-machines', 'host-devices', hostId, uuid],
    queryFn: ({ signal }) =>
      getBff<MachineHostDevice[]>(`${virtualMachineRoute(hostId, uuid)}/definition/host-devices`, signal),
    retry: false,
    refetchOnWindowFocus: false
  })
  if (typeof DOMParser === 'undefined') return null
  const parser = new DOMParser()
  const root = parser.parseFromString(xml, 'application/xml').documentElement
  const source = Array.from(root.children).find(child => child.tagName === 'source')
  if (root.tagName !== 'hostdev' || !source) return null
  const choices = query.data?.filter(item => item.type === root.getAttribute('type')) ?? []
  return (
    <SettingsSection title={t('chooseHostDevice')}>
      <SettingsBlock>
        {query.isPending ? <p role='status'>{t('discovering')}</p> : null}
        {!query.isPending && !choices.length ? (
          <p className='text-sm text-foreground-muted'>{t(query.isError ? 'discoveryFailed' : 'noDevices')}</p>
        ) : null}
        {choices.length ? (
          <Select
            disabled={disabled}
            value=''
            onValueChange={name => {
              const item = choices.find(device => device.name === name)
              if (!item) return
              const next = parser.parseFromString(item.source, 'application/xml').documentElement
              if (next.tagName !== 'source') return
              source.replaceWith(root.ownerDocument.importNode(next, true))
              onChange(new XMLSerializer().serializeToString(root))
            }}
          >
            <SelectTrigger
              aria-label={t('chooseHostDevice')}
              className='w-full'
            >
              <SelectValue placeholder={t('chooseHostDevice')} />
            </SelectTrigger>
            <SelectContent>
              {choices.map(item => (
                <SelectItem
                  key={item.name}
                  value={item.name}
                >
                  {item.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
      </SettingsBlock>
    </SettingsSection>
  )
}
