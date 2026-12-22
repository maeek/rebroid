'use client'

import { Skeleton } from '@/components/ui/skeleton'
import { virtualMachineViews } from '@/shared/model/machines/virtual-machine-links'
import { useShellUser } from '@/shared/model/shell-user-context'
import { MachineLayout } from './machine-layout'
import { MachineViewSkeleton } from './machine-section-loading'
import { useRouteMachineView } from './use-route-machine-view'

/** The machine page's frame with skeletons for the console and the section the address opens. */
export const MachinePageLoading = () => {
  const view = useRouteMachineView(virtualMachineViews)
  return (
    <MachineLayout
      loading
      views={[]}
      view={view}
      viewer={<Skeleton className='aspect-video max-h-[60vh] w-full rounded-panel' />}
    >
      <MachineViewSkeleton
        view={view}
        administration={useShellUser()?.isPlatformAdmin}
      />
    </MachineLayout>
  )
}
