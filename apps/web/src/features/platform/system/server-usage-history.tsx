'use client'

import { useState } from 'react'
import { localDockerHostId } from '@/shared/model/platform/docker-host'
import { HostUsageHistory } from '@/shared/ui/platform/usage-history/host-usage-history'
import { UsageRangeSwitch, type UsageView } from '@/shared/ui/platform/usage-history/usage-range-switch'

/** What the host Rebroid runs on used, below what it uses now. */
export const ServerUsageHistory = () => {
  const [range, setRange] = useState<UsageView>('1h')
  if (range === 'live') return null
  return (
    <HostUsageHistory
      hostId={localDockerHostId}
      range={range}
      switcher={
        <UsageRangeSwitch
          value={range}
          onValueChange={setRange}
        />
      }
    />
  )
}
