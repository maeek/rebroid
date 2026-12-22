import type { ReactNode } from 'react'
import { IconSparkles } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { GradientSparklesIcon } from '@/components/icons/gradient-sparkles-icon'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { SettingsSection, SettingsSections } from '@/shared/ui/settings/settings-layout'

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
    <StandardPage className='gap-2'>
      <PageHeader
        page='/admin/integrations/ai-providers'
        leading={<GradientSparklesIcon className='size-8 max-sm:size-5' />}
        description={t('ai.description')}
        actions={actions}
        breadcrumbRefresh={breadcrumbRefresh}
      />
      <PageContent>
        <SettingsSections>
          <SettingsSection
            icon={<IconSparkles />}
            title={t('ai.suggestions.sectionTitle')}
          >
            {suggestions}
          </SettingsSection>
          {providers}
        </SettingsSections>
      </PageContent>
    </StandardPage>
  )
}
