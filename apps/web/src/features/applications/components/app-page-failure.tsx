'use client'

import { useTranslations } from 'next-intl'
import { pagePath } from '@/shared/navigation/path'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'

export type AppPageFailureState = {
  kind: 'invalid-link' | 'not-found' | 'unavailable'
  requestId?: string
}

export const AppPageFailure = ({ failure = { kind: 'not-found' } }: { failure?: AppPageFailureState }) => {
  const { kind, requestId } = failure
  const t = useTranslations('applications.components.pageFailure')
  const title = t(`${kind}.title`)
  const description = t(`${kind}.description`)

  return (
    <PageLoadFailure
      scope='immersive'
      headingLevel={1}
      className='min-h-(--console-content-height)'
      retry={kind === 'unavailable'}
      title={title}
      description={description}
      artwork={kind === 'invalid-link' ? 'error' : undefined}
      requestId={requestId}
      backAction={{
        label: t('back'),
        href: pagePath('/machines'),
        variant: kind === 'unavailable' ? 'secondary' : 'primary'
      }}
    />
  )
}
