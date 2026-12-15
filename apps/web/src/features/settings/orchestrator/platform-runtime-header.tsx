import { useTranslations } from 'next-intl'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { ResourceLink } from '@/shared/ui/resource-link'

export const PlatformRuntimeHeader = () => {
  const t = useTranslations('settingsOrchestrator')
  return (
    <CompactPageHeader
      section={{ label: t('section'), href: '/admin' }}
      title={t('runtime.title')}
      description={t.rich('runtime.description', {
        link: chunks => <ResourceLink href='/platform/console'>{chunks}</ResourceLink>
      })}
    />
  )
}
