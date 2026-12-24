import type { ComponentType } from 'react'
import dynamic from 'next/dynamic'
import type { ConsoleScreenProps } from './console-screen-props'
import type { ConsoleProtocol } from '@rebroid/core/virtual-machines/console'

/** The screen of each protocol. They load in the browser only and on demand, so no player library reaches the server bundle. */
export const consoleScreens: Record<ConsoleProtocol, ComponentType<ConsoleScreenProps>> = {
  vnc: dynamic(() => import('./console-screen'), { ssr: false }),
  rdp: dynamic(() => import('./rdp-screen'), { ssr: false })
}
