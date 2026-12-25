import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'

/** Says that nothing can connect, because the deployment has no stream relay. */
export const RelayMissingNotice = () => {
  const t = useTranslations('remoteDesktops.relayMissing')
  return (
    <Notice
      tone='warning'
      title={t('title')}
      description={t('description')}
    />
  )
}
