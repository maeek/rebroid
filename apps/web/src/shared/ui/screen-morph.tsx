import { ViewTransition, type ReactNode } from 'react'

/**
 * Names a machine's screen, so opening the machine grows the small one of its tile into the console of its page. Only
 * one screen of a machine may carry it at a time. The browser draws the move over the page, and nothing waits for it.
 */
export const ScreenMorph = ({
  machine,
  children
}: {
  /** The machine's address, or null for a screen that stands on its own. */
  machine: { hostId: string; uuid: string } | null
  children: ReactNode
}) =>
  machine ? (
    <ViewTransition
      name={`screen-${`${machine.hostId}-${machine.uuid}`.replace(/[^\w-]/g, '_')}`}
      share='screen-morph'
      default='none'
    >
      {children}
    </ViewTransition>
  ) : (
    children
  )
