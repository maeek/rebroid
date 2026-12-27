'use client'

import { useContext } from 'react'
import { useRouteSection } from '@/hooks/use-route-section'
import { remoteDesktopViews, type RemoteDesktopView } from '@/shared/model/machines/remote-desktop'
import { ShowMachineScreen } from '@/shared/ui/device-page/show-machine-screen'
import { SessionFilesSection } from '@/shared/ui/machine-files/session-files-section'
import { SharedFolderSection } from '@/shared/ui/shared-folder/shared-folder-section'
import { remoteScreenId } from '../use-screen-calls'
import { RemoteDesktopDetails } from './remote-desktop-details'
import { useRemoteDesktopFrame } from './remote-desktop-frame'
import { RemoteDesktopSectionSkeleton } from './remote-desktop-section-skeleton'

/** The open section of a remote desktop's page, inside its frame. */
export const RemoteDesktopSection = ({ view }: { view: RemoteDesktopView }) => {
  const { desktop, owner, files, connect } = useRemoteDesktopFrame()
  const showScreen = useContext(ShowMachineScreen)
  if (view === 'files') {
    // The screen asks for the sign-in and says how far it is, so the person goes there.
    const onConnect =
      connect &&
      (() => {
        connect()
        showScreen()
      })
    if (desktop.protocol === 'rdp') {
      const computer = remoteScreenId(desktop)
      return (
        <SharedFolderSection
          key={computer}
          computer={computer}
          onConnect={onConnect}
        />
      )
    }
    return (
      <SessionFilesSection
        files={files}
        onConnect={onConnect}
      />
    )
  }
  return (
    <RemoteDesktopDetails
      desktop={desktop}
      owner={owner}
    />
  )
}

/** The section's skeleton while its page loads; the frame above it stays. */
export const RemoteDesktopSectionLoading = () => (
  <RemoteDesktopSectionSkeleton view={useRouteSection(remoteDesktopViews)} />
)
