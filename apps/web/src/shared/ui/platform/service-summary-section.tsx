'use client'

import type { ReactNode } from 'react'
import { IconServer2 } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { CopyButton } from '@/components/ui/copy-button'
import { RowActions } from '@/components/ui/row-actions'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { OverflowText } from '@/shared/ui/overflow-text'
import { SettingsSection } from '@/shared/ui/settings/settings-layout'
import type { DetailField } from '@/shared/ui/detail-fields'

export type ServiceFact = DetailField & { description?: ReactNode }

const rowClassName =
  'flex min-w-0 items-center justify-between gap-x-8 gap-y-2 px-5 py-4 max-sm:px-4 touch:py-5 @max-[34rem]/settings-panel:flex-col @max-[34rem]/settings-panel:items-stretch'

const ServiceFactRow = ({ fact, loading }: { fact: ServiceFact; loading: boolean }) => {
  const t = useTranslations('sharedUi.detailFields')
  const value = fact.value ?? t('notAvailable')
  return (
    <div
      data-row-actions-scope
      className={rowClassName}
    >
      <dt className='grid max-w-[45%] min-w-0 shrink-0 gap-1 @max-[34rem]/settings-panel:max-w-full'>
        {loading ? (
          <Skeleton className='h-3.5 w-28' />
        ) : (
          <span className='text-sm leading-5 font-medium touch:text-base/6'>{fact.label}</span>
        )}
        {!loading && fact.description ? (
          <span className='text-xs leading-relaxed text-foreground-muted touch:text-sm/5'>{fact.description}</span>
        ) : null}
      </dt>
      <dd
        className={cn(
          'flex min-w-0 items-center justify-end gap-1 text-sm leading-6 touch:text-base/6',
          '@max-[34rem]/settings-panel:justify-start',
          fact.code && 'font-mono'
        )}
      >
        {!loading && fact.copyValue ? (
          <RowActions className='@max-[34rem]/settings-panel:order-last'>
            <CopyButton
              iconOnly
              aria-label={t('copy', { label: fact.label })}
              value={fact.copyValue}
              className='size-6 text-foreground-muted [&_svg]:size-3.5'
            />
          </RowActions>
        ) : null}
        {loading ? <Skeleton className='h-4 w-40' /> : null}
        {!loading && typeof value === 'string' ? <OverflowText value={value} /> : null}
        {!loading && typeof value !== 'string' ? <span className='block min-w-0 truncate'>{value}</span> : null}
      </dd>
    </div>
  )
}

/**
 * The block every service page opens with: one row per fact, label on the left and value on the right, in the same
 * shape as the settings rows below it. Long values stay on one line and show in full on hover or by copying; the
 * copy button sits before the value so values stay flush with the row's right edge.
 */
export const ServiceSummarySection = ({
  icon = <IconServer2 />,
  title,
  description,
  facts,
  loading = false,
  headerActions,
  notice,
  children
}: {
  icon?: ReactNode
  title: ReactNode
  description?: ReactNode
  facts: ServiceFact[]
  loading?: boolean
  /** Links and actions beside the heading, such as View logs. */
  headerActions?: ReactNode
  notice?: ReactNode
  /** Further rows of the panel, such as a Restart row. */
  children?: ReactNode
}) => (
  <SettingsSection
    icon={icon}
    title={title}
    description={description}
    actions={headerActions}
    notice={notice}
  >
    {facts.length ? (
      <dl className='min-w-0 divide-y divide-surface-border/45'>
        {facts.map(fact => (
          <ServiceFactRow
            key={fact.label}
            fact={fact}
            loading={loading}
          />
        ))}
      </dl>
    ) : null}
    {children}
  </SettingsSection>
)
