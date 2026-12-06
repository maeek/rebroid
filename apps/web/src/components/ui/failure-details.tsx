import type { ReactNode } from 'react'

export function FailureDetails({ children, requestId }: { children?: ReactNode; requestId?: string | null }) {
  const reference = requestId && requestId !== 'local' ? requestId : null
  if (!children && !reference) return null
  return (
    <details className='min-w-0 max-w-full text-start text-xs leading-5 text-foreground-muted [overflow-wrap:anywhere]'>
      <summary className='w-fit cursor-pointer rounded-control hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring'>
        Error details
      </summary>
      <div className='mt-1 grid gap-1'>
        {children}
        {reference && <p>Reference: {reference}</p>}
      </div>
    </details>
  )
}
