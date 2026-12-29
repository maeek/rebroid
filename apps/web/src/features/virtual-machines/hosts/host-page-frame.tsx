'use client'

import type { ComponentProps, ReactNode } from 'react'
import { useRouteSection } from '@/hooks/use-route-section'
import { useSectionRefresh } from '@/hooks/use-section-refresh'
import { HostPageClient } from './host-page-client'

/** Shows the section in the address with what the page already has. */
export const HostPageFrame = ({
  children,
  ...props
}: Omit<ComponentProps<typeof HostPageClient>, 'view'> & { children: ReactNode }) => {
  const view = useRouteSection<'docker' | 'settings'>(['docker', 'settings'])
  useSectionRefresh(view)
  return (
    <>
      <HostPageClient
        {...props}
        view={view}
      />
      {children}
    </>
  )
}
