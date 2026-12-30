'use client'

import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { forgetEverythingShown } from '@/shared/model/seen-pages'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { useHomeAction } from '@/shared/ui/page/use-home-action'
import { StateView } from '@/shared/ui/state-view'

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations('shell.pageStates')
  const home = useHomeAction()
  const client = useQueryClient()
  // What a page showed before must not come back in place of a refusal.
  useEffect(() => forgetEverythingShown(client), [client])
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
