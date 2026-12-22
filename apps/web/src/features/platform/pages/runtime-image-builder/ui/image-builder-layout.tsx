import type { ReactNode } from 'react'
import { IconBrandGooglePlay, IconHammer } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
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
  const pages = useTranslations('shell.navigation.pages')
  return (
    <StandardPage className='min-w-0'>
      <CompactPageHeader
        inlineActions
        section={{ label: pages('docker') }}
        trail={[
          { label: pages('images'), href: '/runtime/images' },
          ...(mode === 'custom' ? [{ label: t('breadcrumb'), href: '/runtime/images/build' }] : [])
        ]}
        breadcrumbLabel={mode === 'custom' ? t('customBuilder') : t('breadcrumb')}
        title={mode === 'gapps' ? t('gappsTitle') : t('customTitle')}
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
              href: '/runtime/images/build',
              current: mode === 'gapps'
            },
            {
              id: 'custom',
              label: t('customBuilder'),
              icon: <IconHammer className='size-3.5' />,
              href: '/runtime/images/build/custom',
              current: mode === 'custom'
            }
          ]}
        />
        {children}
      </PageContent>
    </StandardPage>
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
