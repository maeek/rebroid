import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { EditorPage } from '@/shared/ui/page/editor-page'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent } from '@/shared/ui/page/page-layout'

export const GeneralSettingsLayout = ({ children }: { children: ReactNode }) => {
  const t = useTranslations('settingsGeneral')
  const tShell = useTranslations('shell')
  return (
    <EditorPage className='gap-2'>
      <PageHeader
        section={{ label: tShell('account.preferences') }}
        title={t('page.title')}
        description={t('page.description')}
      />
      <PageContent>{children}</PageContent>
    </EditorPage>
  )
}
