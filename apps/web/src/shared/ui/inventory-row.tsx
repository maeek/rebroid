import type { ReactNode } from 'react'
import Link from 'next/link'
import type { Route } from 'next'

/** A device in list view: icon, name, a line of facts, its state and its actions. */
export function InventoryRow({
  leading,
  device,
  href,
  badge,
  facts,
  match,
  status,
  children
}: {
  leading: ReactNode
  device: { id: string; name: string }
  href: Route
  badge?: ReactNode
  facts: string
  /** What the search matched when it was not the name. */
  match?: string | null
  status: string
  children: ReactNode
}) {
  return (
    <li className='flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 sm:flex-nowrap'>
      {leading}
      <div className='min-w-40 flex-1'>
        <div className='flex min-w-0 items-center gap-1.5'>
          <Link
            href={href}
            className='inline-block max-w-full truncate align-bottom font-medium text-foreground hover:underline'
          >
            {device.name}
          </Link>
          {badge}
        </div>
        <div className='text-xs leading-5 text-foreground-muted [overflow-wrap:anywhere]'>
          {facts}
          {' · '}
          <span className='font-mono'>{device.id.slice(-8)}</span>
        </div>
        {match && <p className='break-all text-xs text-foreground-muted'>{match}</p>}
      </div>
      {/* On a phone the state and actions drop under the name, in line with it. */}
      <div className='flex items-center gap-3 max-sm:basis-full max-sm:pl-9'>
        <span className='text-xs text-foreground-muted max-sm:mr-auto'>{status}</span>
        <div className='flex shrink-0 items-center gap-1'>{children}</div>
      </div>
    </li>
  )
}
