'use client'

import { useTranslations } from 'next-intl'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { useHomeAction } from '@/shared/ui/page/use-home-action'
import { StateView } from '@/shared/ui/state-view'

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations('shell.pageStates')
  const home = useHomeAction()
  return (
    <StandardPage>
      <PageContent className='pt-8'>
        <StateView
          scope='page'
          kind='error'
          title={t('errorTitle')}
          description={t('errorDescription')}
          requestId={error.digest}
          actions={[{ label: t('retry'), onClick: reset, retry: true }, home]}
        />
      </PageContent>
    </StandardPage>
  )
}
