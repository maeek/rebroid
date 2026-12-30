'use client'

import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { forgetEverythingShown } from '@/shared/model/seen-pages'
import { pagePath } from '@/shared/navigation/path'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { StateView } from '@/shared/ui/state-view'

export default function NotFound() {
  const t = useTranslations('shell.pageStates')
  const client = useQueryClient()
  // A feature that was turned off ends here, and what its pages showed must not come back.
  useEffect(() => forgetEverythingShown(client), [client])
  return (
    <StandardPage>
      <PageContent className='pt-8'>
        <StateView
          scope='page'
          kind='not-found'
          title={t('notFoundTitle')}
          description={t('notFoundDescription')}
          actions={[{ label: t('backToDevices'), href: pagePath('/machines') }]}
        />
      </PageContent>
    </StandardPage>
  )
}
