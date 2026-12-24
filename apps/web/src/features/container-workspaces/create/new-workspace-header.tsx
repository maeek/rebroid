import { useTranslations } from 'next-intl'
import { PageHeader } from '@/shared/ui/page/page-header'

export const NewWorkspaceHeader = () => {
  const t = useTranslations('containerWorkspaces.create')
  return (
    <PageHeader
      page='/machines/new/container'
      description={t('description')}
    />
  )
}
