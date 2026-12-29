'use client'

import type { ComponentProps } from 'react'
import { useRouteSection } from '@/hooks/use-route-section'
import { useSectionRefresh } from '@/hooks/use-section-refresh'
import { networkViews } from './network-model'
import { NetworkPageClient } from './network-page-client'

/** Shows the section of the network that the address names, and stays mounted while that changes. */
export const NetworkPageFrame = (props: Omit<ComponentProps<typeof NetworkPageClient>, 'view'>) => {
  const view = useRouteSection(networkViews)
  useSectionRefresh(view)
  return (
    <NetworkPageClient
      {...props}
      view={view}
    />
  )
}
