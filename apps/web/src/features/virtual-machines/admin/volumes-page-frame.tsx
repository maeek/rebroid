'use client'

import type { ComponentProps } from 'react'
import { useRouteSection } from '@/hooks/use-route-section'
import { useSectionRefresh } from '@/hooks/use-section-refresh'
import { VolumesPageClient } from './volumes-page-client'

type FrameProps = Omit<ComponentProps<typeof VolumesPageClient>, 'view' | 'loading'>

/** Shows the section of the pool that the address names, and stays mounted while that changes. */
export const VolumesPageFrame = (props: FrameProps) => {
  const view = useRouteSection<'volumes'>(['volumes'])
  useSectionRefresh(view)
  return (
    <VolumesPageClient
      {...props}
      view={view}
    />
  )
}

/** The pool's page before its first read, on the section the address names. */
export const VolumesPageLoading = () => (
  <VolumesPageClient
    loading
    view={useRouteSection<'volumes'>(['volumes'])}
  />
)
