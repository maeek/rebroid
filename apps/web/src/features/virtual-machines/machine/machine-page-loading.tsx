'use client'

import { useParams } from 'next/navigation'
import { Skeleton } from '@/components/ui/skeleton'
import { useRouteSection } from '@/hooks/use-route-section'
import { virtualMachineViews } from '@/shared/model/machines/virtual-machine-links'
import { useShellUser } from '@/shared/model/shell-user-context'
import { MachineLayout } from './machine-layout'
import { MachineViewSkeleton } from './machine-section-loading'

/** The machine page's frame with skeletons for the console and the section the address opens. */
export const MachinePageLoading = () => {
  const view = useRouteSection(virtualMachineViews)
  const { hostId, uuid } = useParams<{ hostId?: string; uuid?: string }>()
  return (
    <MachineLayout
      loading
      views={[]}
      view={view}
      screen={hostId && uuid ? { hostId, uuid } : undefined}
      viewer={<Skeleton className='aspect-video max-h-[60vh] w-full rounded-panel' />}
    >
      <MachineViewSkeleton
        view={view}
        administration={useShellUser()?.isPlatformAdmin}
      />
    </MachineLayout>
  )
}
