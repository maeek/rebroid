import type { ReactNode } from 'react'
import { IconAlertTriangle, IconCircleCheck, IconInfoCircle, IconProgressAlert } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FailureDetails } from '@/components/ui/failure-details'
import { MutationButton } from '@/components/ui/mutation-button'
import { Skeleton } from '@/components/ui/skeleton'
import { Surface } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import type { BadgeTone } from '@/components/ui/badge'

export type NoticeTone = 'info' | 'success' | 'warning' | 'danger'

/** A status tone as a notice tone: a notice has no neutral tone, so neutral reads as info. */
export const noticeToneFor = (tone: BadgeTone): NoticeTone => (tone === 'neutral' ? 'info' : tone)

const noticeIcon = (tone: NoticeTone) => {
  if (tone === 'success') return <IconCircleCheck className='size-5' />
  if (tone === 'warning') return <IconProgressAlert className='size-5' />
  if (tone === 'danger') return <IconAlertTriangle className='size-5' />
  return <IconInfoCircle className='size-5' />
}

const noticeRole = (tone: NoticeTone) => (tone === 'danger' ? 'alert' : 'status')

export type NoticeRetry = {
  onRetry: () => void
  /** Without a pending state the action is a plain button rather than a MutationButton. */
  pending?: boolean
  label?: string
  pendingLabel?: string
  variant?: 'ghost' | 'outline'
  size?: 'sm' | 'md'
  /** `actions` places the button in the actions column, `body` below the notice text. */
  placement?: 'actions' | 'body'
}

const NoticeRetryButton = ({ onRetry, pending, label, pendingLabel, variant = 'ghost', size }: NoticeRetry) => {
  const t = useTranslations('ui')
  label ??= t('notice.retry')
  pendingLabel ??= t('notice.retrying')
  return pending === undefined ? (
    <Button
      type='button'
      variant={variant}
      size={size}
      onClick={onRetry}
    >
      {label}
    </Button>
  ) : (
    <MutationButton
      type='button'
      variant={variant}
      size={size}
      pending={pending}
      pendingLabel={pendingLabel}
      onClick={onRetry}
    >
      {label}
    </MutationButton>
  )
}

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
  retry,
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
  /** A retry button, in the actions column unless `placement` is `body`. */
  retry?: NoticeRetry
  title?: ReactNode
  tone?: NoticeTone
}) => {
  const retryButton = retry ? <NoticeRetryButton {...retry} /> : null
  const bodyRetry = retry?.placement === 'body' ? retryButton : null
  const actionsRetry = bodyRetry ? null : retryButton
  return (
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
          {bodyRetry}
          <FailureDetails requestId={requestId}>{details}</FailureDetails>
        </div>
        {actions || actionsRetry ? (
          <div className='col-start-2 flex min-w-0 flex-wrap items-center gap-2 empty:hidden @min-[26rem]:col-start-3 @min-[26rem]:self-center'>
            {actions}
            {actionsRetry}
          </div>
        ) : null}
      </div>
    </Surface>
  )
}
