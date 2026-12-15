import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { GradientSparklesIcon } from '@/components/icons/gradient-sparkles-icon'
import { EditorFormContext } from '@/components/ui/editor-form-context'
import { Skeleton } from '@/components/ui/skeleton'
import { EditorPage } from '@/shared/ui/page/editor-page'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent } from '@/shared/ui/page/page-layout'
import { SettingsSections } from '@/shared/ui/settings/settings-layout'
import type { AutomationAiProvider } from '@/shared/contracts/ai-provider'

export const ProviderEditorLayout = ({
  provider,
  actions,
  health,
  children,
  loading = false
}: {
  provider: Pick<AutomationAiProvider, 'id' | 'label' | 'enabled'>
  loading?: boolean
  actions?: ReactNode
  health?: ReactNode
  children: ReactNode
}) => {
  const t = useTranslations('settingsOrchestrator')
  const availability = provider.enabled ? t('ai.editor.available') : t('ai.editor.disabled')
  return (
    <EditorPage className='gap-2'>
      <CompactPageHeader
        inlineActions
        section={{ label: t('section'), href: '/admin' }}
        trail={[{ label: t('ai.title'), href: '/platform/ai' }]}
        title={loading ? <Skeleton className='h-9 w-48 max-w-[50vw] max-sm:h-7' /> : provider.label}
        breadcrumbLabel={provider.label}
        leading={<GradientSparklesIcon className='size-8 max-sm:size-5' />}
        meta={loading ? <Skeleton className='h-4 w-40' /> : availability}
        actions={actions}
      />
      <PageContent>
        <EditorFormContext.Provider value={false}>
          <SettingsSections>
            {health}
            {children}
          </SettingsSections>
        </EditorFormContext.Provider>
      </PageContent>
    </EditorPage>
  )
}
