import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { GradientSparklesIcon } from '@/components/icons/gradient-sparkles-icon'
import { Section } from '@/components/ui/section'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'

export const AiProvidersPageLayout = ({
  actions,
  breadcrumbRefresh,
  providers,
  suggestions
}: {
  actions?: ReactNode
  breadcrumbRefresh?: ReactNode
  providers: ReactNode
  suggestions: ReactNode
}) => {
  const t = useTranslations('settingsOrchestrator')
  return (
    <StandardPage
      gridToolbar
      className='gap-2'
    >
      <PageHeader
        section={{ label: t('section'), href: '/admin' }}
        title={t('ai.title')}
        leading={<GradientSparklesIcon className='size-8 max-sm:size-5' />}
        description={t('ai.description')}
        actions={actions}
        breadcrumbRefresh={breadcrumbRefresh}
      />
      <PageContent>
        <Section surface='panel'>{suggestions}</Section>
        {providers}
      </PageContent>
    </StandardPage>
  )
}
