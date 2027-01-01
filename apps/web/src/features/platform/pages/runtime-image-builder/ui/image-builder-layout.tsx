import type { ReactNode } from 'react'
import { IconBrandGooglePlay, IconHammer } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { pagePath } from '@/shared/navigation/path'
import { PageWithBar } from '@/shared/ui/page/page-action-bar'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { ResourceNavigation } from '@/shared/ui/resource-navigation'

export const ImageBuilderLayout = ({
  mode,
  actions,
  children
}: {
  mode: 'gapps' | 'custom'
  actions: ReactNode
  children: ReactNode
}) => {
  const t = useTranslations('platformImageBuilder.page')
  return (
    // Both builders go back to the images.
    <PageWithBar page='/admin/docker/images/build'>
      <StandardPage className='min-w-0'>
        <CompactPageHeader
          page={mode === 'custom' ? '/admin/docker/images/build/custom' : '/admin/docker/images/build'}
          description={mode === 'gapps' ? t('gappsDescription') : t('customDescription')}
          actions={actions}
        />
        <PageContent>
          <ResourceNavigation
            label={t('builders')}
            items={[
              {
                id: 'gapps',
                label: t('gappsBuilder'),
                icon: <IconBrandGooglePlay className='size-3.5' />,
                href: pagePath('/admin/docker/images/build'),
                current: mode === 'gapps'
              },
              {
                id: 'custom',
                label: t('customBuilder'),
                icon: <IconHammer className='size-3.5' />,
                href: pagePath('/admin/docker/images/build/custom'),
                current: mode === 'custom'
              }
            ]}
          />
          {children}
        </PageContent>
      </StandardPage>
    </PageWithBar>
  )
}

export const ImageBuilderColumns = ({
  configuration,
  workspace,
  custom = false
}: {
  configuration: ReactNode
  workspace: ReactNode
  custom?: boolean
}) => (
  <div
    className={`@container/builder grid min-w-0 items-start gap-6 ${custom ? 'xl:grid-cols-[minmax(20rem,24rem)_minmax(0,1fr)]' : 'xl:grid-cols-2'}`}
  >
    <div className='grid min-w-0 gap-6 [&>*]:min-w-0'>{configuration}</div>
    <div className='grid min-w-0 gap-6 [&>*]:min-w-0'>{workspace}</div>
  </div>
)
