'use client'

import { useMemo } from 'react'
import { useRouteSection } from '@/hooks/use-route-section'
import { useSectionRefresh } from '@/hooks/use-section-refresh'
import { useStreamed } from '@/hooks/use-streamed'
import { networkViews } from './network-model'
import { NetworkPageClient } from './network-page-client'
import type { NetworkPageData, NetworkPageParts } from './network-page-model'

/** Shows the section of the network that the address names, and stays mounted while that changes. */
export const NetworkPageFrame = ({
  host,
  network = null,
  parts,
  requestId
}: Partial<Pick<NetworkPageData, 'host' | 'network'>> & { parts?: NetworkPageParts; requestId?: string }) => {
  const view = useRouteSection(networkViews)
  useSectionRefresh(view)
  const { data: xml, current: xmlRead } = useStreamed(parts?.xml)
  const { data: machines, current: machinesRead } = useStreamed(parts?.machines)
  const { data: config, current: configRead } = useStreamed(parts?.config)
  const { data: leases, current: leasesRead } = useStreamed(parts?.leases)
  const data = useMemo(
    () => host && { host, network, xml, machines, config, leases },
    [config, host, leases, machines, network, xml]
  )
  return (
    <NetworkPageClient
      data={data}
      reading={parts && !(xmlRead && machinesRead && configRead && leasesRead)}
      requestId={requestId}
      view={view}
    />
  )
}
