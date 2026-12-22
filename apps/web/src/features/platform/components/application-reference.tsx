import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { pagePath } from '@/shared/navigation/path'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { Route } from 'next'

export const ApplicationReference = ({
  id,
  name,
  ownerUsername,
  href = pagePath('/machines/android/[slug]', { slug: id }),
  className
}: {
  id: string
  name?: string | null
  ownerUsername?: string
  href?: Route
  className?: string
}) => {
  const t = useTranslations('platform.inventory')
  const label = name || t('openApplication')

  return (
    <div className={cn('grid min-w-0 gap-1', className)}>
      <ResourceLink
        href={href}
        aria-label={ownerUsername ? `${label} · ${ownerUsername}` : undefined}
        className='whitespace-normal break-words font-medium'
      >
        {label}
        {ownerUsername ? <span className='text-xs text-foreground-muted'>{` · ${ownerUsername}`}</span> : null}
      </ResourceLink>
      <span
        className='truncate font-mono text-xs text-foreground-muted'
        title={id}
      >
        {id}
      </span>
    </div>
  )
}
