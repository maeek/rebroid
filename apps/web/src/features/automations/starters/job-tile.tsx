import { type ReactNode } from 'react'
import Link from 'next/link'
import { controlHoverClassName, controlSurfaceClassName, focusRingClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import type { Route } from 'next'

type Target = { href: Route; onSelect?: undefined } | { href?: undefined; onSelect: () => void }

/** Room for the picture, a name and two lines, so that a tile with less text, or one that still loads, is no smaller. */
export const jobTileSizeClassName = 'h-full min-h-35 touch:min-h-37'

/** One job to begin with: its steps, a name and one line. All of it leads on, and a link in the note stays one. */
export const JobTile = ({
  picture,
  title,
  detail,
  note,
  ...target
}: Target & { picture: ReactNode; title: string; detail: string; note?: ReactNode }) => {
  const nameClassName = cn(
    'rounded-control text-start text-sm leading-5 font-medium after:absolute after:inset-0 after:rounded-control touch:text-base/6',
    'focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring'
  )
  return (
    <li
      className={cn(
        controlSurfaceClassName,
        controlHoverClassName,
        focusRingClassName,
        jobTileSizeClassName,
        'relative grid min-w-0 content-start gap-2.5 rounded-control px-3.5 py-3 motion-safe:transition-colors'
      )}
    >
      {picture}
      <div className='grid min-w-0 gap-0.5'>
        {target.href === undefined ? (
          <button
            type='button'
            className={nameClassName}
            onClick={target.onSelect}
          >
            {title}
          </button>
        ) : (
          <Link
            href={target.href}
            className={nameClassName}
          >
            {title}
          </Link>
        )}
        <p className='text-xs leading-4.5 text-pretty text-foreground-muted touch:text-sm/5'>{detail}</p>
        {note ? <p className='text-xs leading-4.5 text-pretty text-foreground-muted touch:text-sm/5'>{note}</p> : null}
      </div>
    </li>
  )
}

/** Fills its room, and all tiles side by side are as tall as the tallest. */
export const JobTiles = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className='@container/jobs min-w-0'>
    <ul
      aria-label={label}
      className='grid gap-2.5 @lg/jobs:auto-rows-fr @lg/jobs:grid-cols-2 @[88rem]/jobs:grid-cols-3'
    >
      {children}
    </ul>
  </div>
)
