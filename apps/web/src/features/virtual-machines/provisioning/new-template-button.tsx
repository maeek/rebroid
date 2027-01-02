import { IconPlus } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { pagePath } from '@/shared/navigation/path'
import { PageHeaderActionButton } from '@/shared/ui/actions/page-header-action-button'

/** Opens the editor for a new template, which only administrators may use. */
export const NewTemplateButton = () => {
  const t = useTranslations('virtualMachines.templates')
  const router = useRouter()
  return (
    <PageHeaderActionButton
      size='sm'
      icon={IconPlus}
      label={t('new')}
      onClick={() => router.push(pagePath('/admin/virtual-machines/templates/new'))}
    />
  )
}
