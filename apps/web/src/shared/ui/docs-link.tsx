import type { ReactNode } from 'react'
import { IconExternalLink } from '@tabler/icons-react'
import { cn } from '@/lib/utils'
import { docsHref, type DocsReference } from '@/shared/model/docs-links'

/** A text link to a guide on GitHub, in a new tab. */
export const DocsLink = ({
  to,
  label,
  className,
  children
}: {
  to: DocsReference
  /** Names the guide where the text alone is the same for several links. */
  label?: string
  className?: string
  children: ReactNode
}) => (
  <a
    href={docsHref(to)}
    target='_blank'
    rel='noreferrer'
    aria-label={label}
    className={cn(
      'inline-flex items-center gap-1 rounded-control text-primary underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
      className
    )}
  >
    {children}
    <IconExternalLink
      aria-hidden
      className='size-3.5 shrink-0'
    />
  </a>
)
