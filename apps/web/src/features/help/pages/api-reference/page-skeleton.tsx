import { useTranslations } from 'next-intl'
import { Skeleton } from '@/components/ui/skeleton'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'

export const ApiReferencePageSkeleton = () => {
  const t = useTranslations('help.apiReference')
  return (
    <StandardPage>
      <PageHeader title={t('title')} />
      <PageContent>
        <Skeleton className='h-6 w-40' />
        <Skeleton className='h-16 w-full' />
        <Skeleton className='h-32 w-full' />
      </PageContent>
    </StandardPage>
  )
}
