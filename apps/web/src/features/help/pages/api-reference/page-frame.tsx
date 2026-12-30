import type { ReactNode } from 'react'
import { IconDownload } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'

export const ApiReferenceFrame = ({ children }: { children: ReactNode }) => {
  const t = useTranslations('help.apiReference')
  return (
    <StandardPage>
      <PageHeader
        page='/help/api'
        actions={
          <Button
            asChild
            variant='secondary'
          >
            <a
              href='/api/public/v1/openapi.json'
              download='rebroid-openapi.json'
            >
              <IconDownload aria-hidden='true' /> {t('download')}
            </a>
          </Button>
        }
      />
      <PageContent>{children}</PageContent>
    </StandardPage>
  )
}
