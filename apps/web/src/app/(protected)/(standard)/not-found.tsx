'use client'

import { useTranslations } from 'next-intl'
import { pagePath } from '@/shared/navigation/path'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { StateView } from '@/shared/ui/state-view'

export default function NotFound() {
  const t = useTranslations('shell.pageStates')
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
