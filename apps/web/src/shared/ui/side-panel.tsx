'use client'

import {
  createContext,
  useContext,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type RefObject
} from 'react'
import { createPortal } from 'react-dom'
import { animateIfAllowed, easeOutStrong, useLeaving } from '@/hooks/use-leaving'
import { DataGridDetailsResize } from './data-grid/data-grid-details-resize'

/** Room for a page with a panel beside it, and a mouse. */
export const sidePanelViewport = '(min-width: 80rem) and (pointer: fine)'

/** As long as the page takes to make room, which is `--grid-details-duration` in globals.css. */
const slideMs = 200
const offScreen = 'translateX(calc(100% + 0.5rem))'

type Occupant = { replaced: () => void }
let occupant: Occupant | null = null

/**
 * Takes the place at the right edge of the screen, where the page makes room for one panel and leaves the shortcuts out
 * (`data-grid-details` in globals.css). A panel that opens there replaces the one before, which hears of it.
 *
 * Not inside the component: there, React Compiler reads `occupant` again in place of `previous`, after it has changed,
 * so a panel would replace itself and close as soon as it opened.
 */
const takePlace = (self: Occupant) => {
  const previous = occupant
  occupant = self
  document.documentElement.dataset.gridDetails = ''
  previous?.replaced()
  return {
    replaces: previous !== null,
    leave: () => {
      if (occupant !== self) return
      occupant = null
      delete document.documentElement.dataset.gridDetails
    }
  }
}
const placeIsTaken = () => occupant !== null

let moving = 0

/** The page moves along with the panel until the returned function is called. Otherwise it makes room at once. */
const movePage = () => {
  const root = document.documentElement
  moving += 1
  root.dataset.gridDetailsMotion = ''
  let ended = false
  return () => {
    if (ended) return
    ended = true
    moving -= 1
    if (moving === 0) delete root.dataset.gridDetailsMotion
  }
}

type Motion = { from: () => string; stop: () => void }

/**
 * Slides a panel over the right edge of the screen, from where `before` has brought it. Undefined where there is no
 * motion. Anything that reads a style must come after `movePage`, or the page is already at its new width.
 */
const slide = (panel: HTMLElement, direction: 'in' | 'out', before?: Motion, onEnd?: () => void) => {
  const settle = movePage()
  const start = before?.from() ?? (direction === 'in' ? offScreen : 'none')
  const animation = animateIfAllowed(
    panel,
    [{ transform: start }, { transform: direction === 'in' ? 'none' : offScreen }],
    { duration: slideMs, easing: easeOutStrong, fill: direction === 'out' ? 'forwards' : 'none' }
  )
  before?.stop()
  if (!animation) {
    settle()
    return undefined
  }
  animation.onfinish = () => {
    settle()
    onEnd?.()
  }
  const motion: Motion = {
    from: () => getComputedStyle(panel).transform,
    stop: () => {
      animation.onfinish = null
      animation.cancel()
      settle()
    }
  }
  return motion
}

const PresenceContext = createContext({ leaving: false, moves: false, gone: () => {} })

/**
 * Around a `SidePanel` that comes and goes: keeps the panel until it has slid out of view.
 *
 * `ready` says that the page is settled and could show a panel. One that is open from the start, such as from a shared
 * link, is just there.
 */
export const SidePanelPresence = ({ ready, children }: { ready: boolean; children: ReactNode }) => {
  const { shown, leaving, gone } = useLeaving(children || null)
  const [moves, setMoves] = useState(false)
  if (ready && !children && !moves) setMoves(true)
  return <PresenceContext value={{ leaving, moves, gone }}>{shown}</PresenceContext>
}

/** Whether the panel around this is on its way out, and must not act any more. */
export const useSidePanelLeaving = () => useContext(PresenceContext).leaving

/**
 * A panel at the right edge of the screen beside the page, in the place of the shortcuts. There is one at a time. It
 * slides in while the page makes room, and a panel that replaces another only fades in. Needs `SidePanelPresence`.
 */
export const SidePanel = ({
  panelRef,
  onReplaced,
  children,
  ...props
}: {
  panelRef: RefObject<HTMLElement | null>
  /** Another panel took the place. */
  onReplaced: () => void
  children: ReactNode
} & Omit<ComponentProps<'aside'>, 'ref' | 'className' | 'tabIndex' | 'inert'> & { 'data-slot': string }) => {
  const { leaving, moves, gone } = useContext(PresenceContext)
  const motionRef = useRef<Motion>(undefined)
  const replaced = useEffectEvent(onReplaced)
  const isGone = useEffectEvent(gone)
  const enter = useEffectEvent((panel: HTMLElement, replaces: boolean) => {
    if (moves && !replaces) return slide(panel, 'in', motionRef.current)
    motionRef.current?.stop()
    if (replaces) animateIfAllowed(panel, [{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: 'ease-out' })
    return undefined
  })

  useLayoutEffect(() => {
    const panel = panelRef.current
    if (!panel) return
    if (leaving) {
      // Where another panel has replaced this one, it is already there.
      if (placeIsTaken()) motionRef.current?.stop()
      const motion = placeIsTaken() ? undefined : slide(panel, 'out', motionRef.current, () => isGone())
      motionRef.current = motion
      if (!motion) isGone()
      return
    }
    const place = takePlace({ replaced: () => replaced() })
    motionRef.current = enter(panel, place.replaces)
    return place.leave
  }, [leaving, panelRef])
  useEffect(
    () => () => {
      motionRef.current?.stop()
      // Strict Mode runs the effects again, and the next motion must not start where this one stopped.
      motionRef.current = undefined
    },
    []
  )

  return createPortal(
    <aside
      {...props}
      ref={panelRef}
      tabIndex={-1}
      inert={leaving}
      className='fixed inset-y-2 right-2 z-30 flex w-(--grid-details-width) flex-col rounded-panel bg-surface-navigation text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring'
    >
      <DataGridDetailsResize panelRef={panelRef} />
      {children}
    </aside>,
    document.body
  )
}
