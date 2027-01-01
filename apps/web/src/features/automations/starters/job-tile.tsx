import { type ReactNode } from 'react'
import { type Icon } from '@tabler/icons-react'
import Link from 'next/link'
import { controlHoverClassName, controlSurfaceClassName, focusRingClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import type { Route } from 'next'

type Target = { href: Route; onSelect?: undefined } | { href?: undefined; onSelect: () => void }

/** One way to begin a workflow: an icon, a name and one line. All of it leads on, and a link in the note stays one. */
export const JobTile = ({
  icon: TileIcon,
  title,
  detail,
  note,
  ...target
}: Target & { icon: Icon; title: string; detail: string; note?: ReactNode }) => {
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
        'relative grid min-h-16 min-w-0 grid-cols-[auto_minmax(0,1fr)] content-start items-start gap-x-3 gap-y-1 rounded-control px-3.5 py-3 motion-safe:transition-colors'
      )}
    >
      <TileIcon
        aria-hidden
        className='size-5 text-foreground-muted touch:mt-0.5'
      />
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

export const JobTiles = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className='@container/jobs min-w-0'>
    <ul
      aria-label={label}
      className='grid max-w-[70rem] gap-2.5 @lg/jobs:grid-cols-2 @3xl/jobs:grid-cols-3'
    >
      {children}
    </ul>
  </div>
)
