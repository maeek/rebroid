'use client'

import { useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { isRemoteDesktopProtocol } from '@/shared/model/machines/remote-desktop'
import { RemoteScreen } from '@/shared/ui/remote-screen/remote-screen'
import { remoteScreenId, useScreenCalls } from '../use-screen-calls'
import type { RemoteDesktop } from '@/shared/contracts/remote-desktops'

/** The screen remembers by itself which sign-in was saved, and reading the page again could take it away. */
const staysAsItIs = () => undefined

/** The screen alone. Whoever opens this page chose to connect. */
export const RemoteDesktopViewer = ({ desktop, mayChange }: { desktop: RemoteDesktop; mayChange: boolean }) => {
  const router = useRouter()
  const onOutdated = useCallback(() => router.refresh(), [router])
  const calls = useScreenCalls(desktop, { onOutdated, onChanged: mayChange ? staysAsItIs : undefined })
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
    />
  )
}
