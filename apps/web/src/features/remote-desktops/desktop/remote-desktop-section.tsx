'use client'

import { useContext, type ReactNode } from 'react'
import { useRouteSection } from '@/hooks/use-route-section'
import {
  isRemoteDesktopProtocol,
  remoteDesktopBffPath,
  remoteDesktopViews,
  type RemoteDesktopView
} from '@/shared/model/machines/remote-desktop'
import { ConnectionDiagnostics } from '@/shared/ui/connection-diagnostics/connection-diagnostics'
import { ShowMachineScreen } from '@/shared/ui/device-page/show-machine-screen'
import { SessionFilesSection } from '@/shared/ui/machine-files/session-files-section'
import { SharedFolderSection } from '@/shared/ui/shared-folder/shared-folder-section'
import { remoteScreenId } from '../use-screen-calls'
import { RemoteDesktopDetails } from './remote-desktop-details'
import { useRemoteDesktopFrame } from './remote-desktop-frame'
import { remoteDesktopViewsFor } from './remote-desktop-views'
import type { RemoteDesktopAbilities } from '@/shared/permissions/remote-desktops'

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
  if (view === 'diagnostics') {
    if (!isRemoteDesktopProtocol(desktop.protocol)) return null
    return (
      <ConnectionDiagnostics
        // A check says nothing about another computer.
        key={remoteScreenId(desktop)}
        route={remoteDesktopBffPath(desktop.id)}
        protocol={desktop.protocol}
        pinned={desktop.identity.pinned}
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

/**
 * The section that the address names, drawn by the frame that stays, so that a click on a tab shows it at once. The
 * page below it only checks once more whether the account may open it.
 */
export const RemoteDesktopRouteSection = ({
  abilities,
  children
}: {
  abilities: Pick<RemoteDesktopAbilities, 'open'>
  children: ReactNode
}) => {
  const view = useRouteSection(remoteDesktopViews)
  const { desktop } = useRemoteDesktopFrame()
  return (
    <>
      {remoteDesktopViewsFor(desktop, abilities).includes(view) ? <RemoteDesktopSection view={view} /> : null}
      {children}
    </>
  )
}
