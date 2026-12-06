import type { ReactNode } from 'react'
import { IconAlertTriangle, IconCircleCheck, IconInfoCircle, IconProgressAlert } from '@tabler/icons-react'
import { FailureDetails } from '@/components/ui/failure-details'
import { Skeleton } from '@/components/ui/skeleton'
import { Surface } from '@/components/ui/surface'
import { cn } from '@/lib/utils'

export type NoticeTone = 'info' | 'success' | 'warning' | 'danger'

const noticeIcon = (tone: NoticeTone) => {
  if (tone === 'success') return <IconCircleCheck className='size-5' />
  if (tone === 'warning') return <IconProgressAlert className='size-5' />
  if (tone === 'danger') return <IconAlertTriangle className='size-5' />
  return <IconInfoCircle className='size-5' />
}

const noticeRole = (tone: NoticeTone) => (tone === 'danger' ? 'alert' : 'status')

export const Notice = ({
  actions,
  children,
  className,
  description,
  details,
  requestId,
  icon,
  live = 'polite',
  loading = false,
  title,
  tone = 'info'
}: {
  actions?: ReactNode
  children?: ReactNode
  className?: string
  details?: ReactNode
  requestId?: string | null
  description?: ReactNode
  icon?: ReactNode
  live?: 'off' | 'polite' | 'assertive'
  loading?: boolean
  title?: ReactNode
  tone?: NoticeTone
}) => (
  <Surface
    level='band'
    tone={loading || tone === 'warning' ? 'neutral' : tone}
    data-tone={loading ? 'neutral' : tone}
    role={loading ? undefined : noticeRole(tone)}
    aria-busy={loading || undefined}
    aria-live={loading ? undefined : live}
    className={cn('@container w-full min-w-0 px-4 py-3 text-sm', className)}
  >
    <div className='grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-2 @min-[26rem]:grid-cols-[auto_minmax(0,1fr)_auto]'>
      <span
        aria-hidden='true'
        className={cn('mt-0.5 shrink-0', !loading && tone === 'warning' && 'text-warning')}
      >
        {loading ? (
          <Skeleton
            as='span'
            className='block size-5'
          />
        ) : (
          (icon ?? noticeIcon(tone))
        )}
      </span>
      <div className='grid min-w-0 gap-1 [overflow-wrap:anywhere]'>
        {title ? <div className='font-medium text-foreground'>{title}</div> : null}
        {description ? <div className='text-foreground-muted'>{description}</div> : null}
        {children}
        <FailureDetails requestId={requestId}>{details}</FailureDetails>
      </div>
      {actions ? (
        <div className='col-start-2 flex min-w-0 flex-wrap items-center gap-2 @min-[26rem]:col-start-3 @min-[26rem]:self-center'>
          {actions}
        </div>
      ) : null}
    </div>
  </Surface>
)
