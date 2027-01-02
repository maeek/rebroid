'use client'

import { useId, type ReactNode } from 'react'
import { Checkbox } from '@/components/ui/checkbox'
import { HostName } from './host-name'

export type HostCheck = {
  id: string
  name: string
  /** What to know of it, behind its name. */
  note?: ReactNode
}

/** Hosts to choose any of. */
export const HostChecklist = ({
  label,
  hosts,
  chosen,
  onChange
}: {
  label: string
  hosts: readonly HostCheck[]
  chosen: readonly string[]
  onChange: (hostIds: string[]) => void
}) => {
  const id = useId()
  return (
    <ul
      aria-label={label}
      className='scrollbar-thin grid max-h-60 gap-1 overflow-y-auto'
    >
      {hosts.map(({ id: hostId, name, note }) => (
        <li
          key={hostId}
          className='flex min-h-9 min-w-0 items-center gap-3 px-1 text-sm touch:min-h-11'
        >
          <Checkbox
            id={`${id}-${hostId}`}
            aria-labelledby={`${id}-${hostId}-label`}
            checked={chosen.includes(hostId)}
            onCheckedChange={checked =>
              onChange(
                hosts
                  .map(host => host.id)
                  .filter(other => (other === hostId ? checked === true : chosen.includes(other)))
              )
            }
          />
          <label
            id={`${id}-${hostId}-label`}
            htmlFor={`${id}-${hostId}`}
            className='flex min-w-0 flex-1 flex-wrap items-center gap-x-2'
          >
            <HostName
              hostId={hostId}
              name={name}
            />
            {note ? <span className='text-foreground-muted'>{note}</span> : null}
          </label>
        </li>
      ))}
    </ul>
  )
}
