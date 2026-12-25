import type { ComponentType } from 'react'
import dynamic from 'next/dynamic'
import type { ConsoleScreenProps } from './console-screen-props'
import type { ConsoleScreenProtocol } from './console-session'

/** The screen of each protocol. They load in the browser only and on demand, so no player library reaches the server bundle. */
export const consoleScreens: Record<ConsoleScreenProtocol, ComponentType<ConsoleScreenProps>> = {
  vnc: dynamic(() => import('./console-screen'), { ssr: false }),
  rdp: dynamic(() => import('./rdp-screen'), { ssr: false }),
  ssh: dynamic(() => import('../terminal/terminal-screen'), { ssr: false })
}
