import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { pagePath } from '@/shared/navigation/path'

/** Alerts work without a destination, but then nobody hears of one while the console is closed. */
export const NothingSentNotice = () => {
  const t = useTranslations('alerts.nothingSent')
  return (
    <Notice
      title={t('title')}
      description={t('description')}
      actions={
        <Button
          asChild
          size='sm'
          variant='outline'
        >
          <Link href={pagePath('/admin/system/alerts/destinations')}>{t('open')}</Link>
        </Button>
      }
    />
  )
}
