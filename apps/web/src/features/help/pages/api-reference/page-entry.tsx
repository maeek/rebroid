import { IconDownload } from '@tabler/icons-react'
import { getTranslations } from 'next-intl/server'
import { Button } from '@/components/ui/button'
import { getCurrentUser } from '@/server/auth/authorization'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { ApiPlayground } from './playground'

export default async function ApiReferencePage() {
  await getCurrentUser()
  const t = await getTranslations('help.apiReference')
  return (
    <StandardPage>
      <PageHeader
        title={t('title')}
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
      <PageContent>
        <ApiPlayground />
      </PageContent>
    </StandardPage>
  )
}
