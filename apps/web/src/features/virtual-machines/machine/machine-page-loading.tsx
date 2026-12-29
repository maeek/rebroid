'use client'

import { useParams } from 'next/navigation'
import { useRouteSection } from '@/hooks/use-route-section'
import { virtualMachineViews } from '@/shared/model/machines/virtual-machine-links'
import { useShellUser } from '@/shared/model/shell-user-context'
import { ConsolePlayerSkeleton } from '@/shared/ui/console-player/console-player-skeleton'
import { MachineLayout } from './machine-layout'
import { MachineViewSkeleton } from './machine-section-loading'
import { useListedMachine } from './use-listed-machine'

/** The machine page's frame with skeletons for the section the address opens, and for the console if it will have one. */
export const MachinePageLoading = () => {
  const view = useRouteSection(virtualMachineViews)
  const { hostId, uuid } = useParams<{ hostId?: string; uuid?: string }>()
  const { running, screen } = useListedMachine(hostId, uuid)
  return (
    <MachineLayout
      loading
      views={[]}
      view={view}
      screen={hostId && uuid ? { hostId, uuid } : undefined}
      viewer={<ConsolePlayerSkeleton />}
      viewerOnDesktop={screen}
    >
      <MachineViewSkeleton
        view={view}
        running={running}
        administration={useShellUser()?.isPlatformAdmin}
      />
    </MachineLayout>
  )
}
