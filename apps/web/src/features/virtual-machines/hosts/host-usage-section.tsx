'use client'

import { useState } from 'react'
import { localDockerHostId } from '@/shared/model/platform/docker-host'
import { HostUsageHistory } from '@/shared/ui/platform/usage-history/host-usage-history'
import { UsageRangeSwitch, type UsageView } from '@/shared/ui/platform/usage-history/usage-range-switch'
import { isLocalHost } from './host-model'
import { HostResourcesSection } from './host-resources-section'
import type { HostMetrics } from '@/shared/contracts/metrics'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

/**
 * What a host used and uses. The past comes from Rebroid's own measurements, which need no virtual machines; the live
 * graph comes from libvirt. A host over SSH has only the live one.
 */
export const HostUsageSection = ({
  host,
  virtualMachinesEnabled,
  initialMetrics
}: {
  host: VirtualMachineHost
  virtualMachinesEnabled: boolean
  initialMetrics?: HostMetrics
}) => {
  const live = virtualMachinesEnabled && host.state.state === 'connected'
  const [chosen, setChosen] = useState<UsageView>(live && initialMetrics?.state === 'unsupported' ? 'live' : '1h')
  if (host.kind === 'ssh') return live ? <HostResourcesSection host={host} /> : null
  const view = chosen === 'live' && !live ? '1h' : chosen
  const switcher = (
    <UsageRangeSwitch
      value={view}
      live={live}
      onValueChange={setChosen}
    />
  )
  if (view === 'live')
    return (
      <HostResourcesSection
        host={host}
        switcher={switcher}
      />
    )
  return (
    <HostUsageHistory
      hostId={isLocalHost(host) ? localDockerHostId : host.id}
      range={view}
      switcher={switcher}
      initialMetrics={view === '1h' ? initialMetrics : undefined}
    />
  )
}
