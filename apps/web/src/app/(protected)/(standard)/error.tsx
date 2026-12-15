'use client'

import { useTranslations } from 'next-intl'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { StateView } from '@/shared/ui/state-view'

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations('shell.pageStates')
  return (
    <StandardPage>
      <PageContent className='pt-8'>
        <StateView
          scope='page'
          kind='error'
          title={t('errorTitle')}
          description={t('errorDescription')}
          requestId={error.digest}
          actions={[
            { label: t('retry'), onClick: reset, retry: true },
            { label: t('goToOverview'), href: '/platform' }
          ]}
        />
      </PageContent>
    </StandardPage>
  )
}
