'use client'

import { useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { RemoteScreen } from '@/shared/ui/remote-screen/remote-screen'
import { isRemoteDesktopProtocol } from '../protocol'
import { remoteScreenId, useScreenCalls } from '../use-screen-calls'
import type { RemoteDesktop } from '@/shared/contracts/remote-desktops'

/** The screen alone. Whoever opens this page chose to connect. */
export const RemoteDesktopViewer = ({ desktop }: { desktop: RemoteDesktop }) => {
  const router = useRouter()
  const onOutdated = useCallback(() => router.refresh(), [router])
  const calls = useScreenCalls(desktop, { onOutdated })
  const { protocol, name } = desktop
  if (!isRemoteDesktopProtocol(protocol)) return null
  return (
    <RemoteScreen
      key={remoteScreenId(desktop)}
      protocol={protocol}
      name={name}
      {...calls}
      connectAtOnce
      icon='desktop'
      fill
      className='min-h-0 flex-1 rounded-none border-0'
    />
  )
}
