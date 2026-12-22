import { useTranslations } from 'next-intl'
import { pagePath } from '@/shared/navigation/path'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { ResourceLink } from '@/shared/ui/resource-link'

export const PlatformRuntimeHeader = () => {
  const t = useTranslations('settingsOrchestrator')
  return (
    <CompactPageHeader
      page='/admin/android/defaults'
      description={t.rich('runtime.description', {
        link: chunks => <ResourceLink href={pagePath('/admin/android/viewer')}>{chunks}</ResourceLink>
      })}
    />
  )
}
