'use client'

import { useState } from 'react'
import { localDockerHostId } from '@/shared/model/platform/docker-host'
import { HostUsageHistory } from '@/shared/ui/platform/usage-history/host-usage-history'
import { UsageRangeSwitch, type UsageView } from '@/shared/ui/platform/usage-history/usage-range-switch'
import { isLocalHost } from './host-model'
import { HostResourcesSection } from './host-resources-section'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

/**
 * What a host used and uses. The past comes from Rebroid's own measurements, which need no virtual machines; the live
 * graph comes from libvirt. A host over SSH has only the live one.
 */
export const HostUsageSection = ({
  host,
  virtualMachinesEnabled
}: {
  host: VirtualMachineHost
  virtualMachinesEnabled: boolean
}) => {
  const live = virtualMachinesEnabled && host.state.state === 'connected'
  const [chosen, setChosen] = useState<UsageView>()
  if (host.kind === 'ssh') return live ? <HostResourcesSection host={host} /> : null
  const metricsHostId = isLocalHost(host) ? localDockerHostId : host.id
  const view = !chosen || (chosen === 'live' && !live) ? '1h' : chosen
  const switcher = (value: UsageView) => (
    <UsageRangeSwitch
      value={value}
      live={live}
      onValueChange={setChosen}
    />
  )
  const liveGraph = (
    <HostResourcesSection
      host={host}
      metricsHostId={metricsHostId}
      switcher={switcher('live')}
    />
  )
  if (view === 'live') return liveGraph
  return (
    <HostUsageHistory
      hostId={metricsHostId}
      range={view}
      switcher={switcher(view)}
      whenUnsupported={live && !chosen ? liveGraph : undefined}
    />
  )
}
