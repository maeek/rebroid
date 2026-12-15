'use client'

import { useId, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'

export const ServicesPageLayout = ({
  breadcrumbRefresh,
  children
}: {
  breadcrumbRefresh?: ReactNode
  children: ReactNode
}) => {
  const t = useTranslations('platformServices.page')
  return (
    <StandardPage
      gridToolbar
      className='gap-2'
    >
      <CompactPageHeader
        section={{ label: t('section'), href: '/admin' }}
        title={t('title')}
        description={t('description')}
        breadcrumbRefresh={breadcrumbRefresh}
      />
      <PageContent>{children}</PageContent>
    </StandardPage>
  )
}

/** The service list on the System health page, between the host vitals and host details. */
export const ServicesSection = ({ checkedAt, children }: { checkedAt?: string; children: ReactNode }) => {
  const t = useTranslations('platformServices.section')
  const headingId = useId()
  return (
    <section
      aria-labelledby={headingId}
      className='grid min-w-0 gap-2'
    >
      <div className='flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1'>
        <h2
          id={headingId}
          className='text-base font-medium'
        >
          {t('title')}
        </h2>
        {checkedAt && (
          <p className='text-xs text-foreground-muted'>
            {t.rich('lastChecked', {
              time: () => (
                <DateTimeValue
                  value={checkedAt}
                  compact
                />
              )
            })}
          </p>
        )}
      </div>
      {children}
    </section>
  )
}
