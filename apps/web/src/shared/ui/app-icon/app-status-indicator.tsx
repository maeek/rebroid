import { IconActivity, IconClock } from '@tabler/icons-react'
import { StatusDot, statusDotClassName } from '@/components/ui/status-dot'
import { cn } from '@/lib/utils'
import { getAppStatusTone } from '@/shared/model/applications/app-status-label'
import type { RecentApp } from '@/shared/contracts/recent-app'

export const AppStatusIndicator = ({
  status,
  statusKey,
  label,
  variant = 'label',
  className
}: {
  status: NonNullable<RecentApp['status']>
  /** The state's id from `getAppStatusKey`, which sets the tone (a stopping app is shown as busy). */
  statusKey?: string | null
  label: string
  variant?: 'label' | 'icon' | 'dot' | 'text'
  className?: string
}) => {
  const tone = getAppStatusTone(status, statusKey)
  if (variant === 'text') {
    return (
      <span
        title={label}
        className={cn(
          'truncate text-xs capitalize text-foreground-muted',
          tone === 'danger' && 'text-danger',
          tone === 'success' && 'text-success',
          tone === 'info' && 'text-info',
          className
        )}
      >
        {label}
      </span>
    )
  }
  if (variant !== 'label') {
    const running = tone === 'success'
    const Icon = running ? IconActivity : IconClock
    return (
      <span
        role='img'
        aria-label={label}
        title={label}
        className={cn(
          'inline-flex shrink-0',
          variant === 'dot' && statusDotClassName({ tone, neutral: 'muted', size: 'sm' }),
          className
        )}
      >
        {variant === 'icon' ? (
          <Icon
            aria-hidden='true'
            className={cn('size-3.5', running ? 'text-success' : 'text-info')}
          />
        ) : null}
      </span>
    )
  }
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-1.5 text-xs text-foreground-muted', className)}>
      <StatusDot
        tone={tone}
        neutral='muted'
        size='sm'
      />
      <span
        className='truncate capitalize'
        title={label}
      >
        {label}
      </span>
    </span>
  )
}
