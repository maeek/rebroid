'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { VirtualMachineEventsProvider } from '@/shared/model/virtual-machines/use-virtual-machine-events'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { SettingsItem, SettingsSection, SettingsSections } from '@/shared/ui/settings/settings-layout'
import { isLocalHost } from './host-model'
import { HostResourcesSection } from './host-resources-section'
import {
  HostAccessKeyArea,
  HostConnectionSection,
  HostOverviewSection,
  HostRemoveSection,
  HostStateNotice,
  type RekeyedKey
} from './host-sections'
import { HostStateBadge } from './host-state-badge'
import { useLiveHosts } from './use-live-hosts'
import type { HostConsoleStates } from '@/shared/contracts/virtual-machine-host-console'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

const HostLinks = ({ host }: { host: VirtualMachineHost }) => {
  const t = useTranslations('virtualMachines.hosts.links')
  const query = `?host=${encodeURIComponent(host.id)}`
  return (
    <SettingsSection title={t('title')}>
      <SettingsItem
        title={t('networks')}
        description={t('networksDescription')}
      >
        <Button
          asChild
          variant='outline'
          size='sm'
        >
          <Link href={`/virtual-machines/networks${query}`}>{t('open')}</Link>
        </Button>
      </SettingsItem>
      <SettingsItem
        title={t('storagePools')}
        description={t('storagePoolsDescription')}
      >
        <Button
          asChild
          variant='outline'
          size='sm'
        >
          <Link href={`/virtual-machines/storage-pools${query}`}>{t('open')}</Link>
        </Button>
      </SettingsItem>
    </SettingsSection>
  )
}

const HostPage = ({
  hostId,
  initialHosts,
  initialConsoles,
  featureEnabled,
  initialRekeyed
}: {
  hostId: string
  initialHosts: VirtualMachineHost[]
  initialConsoles?: HostConsoleStates
  featureEnabled: boolean
  initialRekeyed?: RekeyedKey
}) => {
  const t = useTranslations('virtualMachines.hosts')
  // A new key lives only in this page: leaving it drops the key for good.
  const [rekeyed, setRekeyed] = useState<RekeyedKey | null>(initialRekeyed ?? null)
  const navigation = useTranslations('shell.navigation')
  const { hosts, list, consoles } = useLiveHosts(initialHosts, featureEnabled, initialConsoles)
  const host =
    hosts.find(candidate => candidate.id === hostId) ?? initialHosts.find(candidate => candidate.id === hostId)
  const hostMachines = useMemo(() => {
    if (!host || !list?.hosts.some(status => status.hostId === host.id && status.available)) return undefined
    return list.machines.filter(machine => machine.hostId === host.id)
  }, [host, list])
  const machineCount = hostMachines?.length
  if (!host) return null
  const local = isLocalHost(host)
  const sections = (
    <>
      {local ? null : (
        <HostRemoveSection
          host={host}
          machines={hostMachines}
        />
      )}
      <HostOverviewSection
        host={host}
        machineCount={machineCount}
        console={consoles[host.id]}
      />
      {featureEnabled ? <HostResourcesSection host={host} /> : null}
      {featureEnabled ? <HostLinks host={host} /> : null}
    </>
  )

  return (
    <StandardPage className='gap-2'>
      <PageHeader
        section={{ label: navigation('groups.virtualMachines') }}
        trail={[{ label: t('title'), href: '/virtual-machines/hosts' }]}
        title={host.name}
        breadcrumbLabel={host.name}
        description={local ? t('local') : undefined}
        badges={
          <>
            <HostStateBadge host={host} />
            <Badge variant='neutral'>{t(`kind.${host.kind}`)}</Badge>
          </>
        }
      />
      <PageContent>
        {local ? (
          <SettingsSections>
            <HostStateNotice
              host={host}
              onRekeyed={setRekeyed}
            />
            {sections}
          </SettingsSections>
        ) : (
          <HostConnectionSection
            key={host.id}
            host={host}
            lead={
              <HostStateNotice
                host={host}
                onRekeyed={setRekeyed}
              />
            }
            access={
              <HostAccessKeyArea
                host={host}
                rekeyed={rekeyed}
                onRekeyed={setRekeyed}
              />
            }
          >
            {sections}
          </HostConnectionSection>
        )}
      </PageContent>
    </StandardPage>
  )
}

export const HostPageClient = (props: {
  hostId: string
  initialHosts: VirtualMachineHost[]
  initialConsoles?: HostConsoleStates
  featureEnabled: boolean
  initialRekeyed?: RekeyedKey
}) => (
  <VirtualMachineEventsProvider enabled={props.featureEnabled}>
    <HostPage {...props} />
  </VirtualMachineEventsProvider>
)
