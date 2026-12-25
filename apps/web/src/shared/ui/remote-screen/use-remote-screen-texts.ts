import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import type { ConsoleTexts } from '@/shared/ui/console-player/console-texts'

/** The words of the console player for a computer that is no virtual machine of Rebroid. */
export const useRemoteScreenTexts = (name: string): ConsoleTexts => {
  const t = useTranslations('remoteScreen')
  return useMemo(
    () => ({
      label: t('label', { name }),
      connecting: t('state.connecting', { name }),
      reconnecting: t('state.reconnecting', { name }),
      failed: t('state.failed', { name }),
      disconnected: t('state.disconnected', { name }),
      closed: closure => t(`closed.${closure}`),
      resizeGuest: t('resize.label'),
      resizeGuestDescription: t('resize.description'),
      sendClipboard: t('clipboard.sendNow'),
      clipboardSendLabel: t('clipboard.sendLabel'),
      clipboardSend: t('clipboard.send'),
      clipboardReceivedLabel: t('clipboard.receivedLabel')
    }),
    [t, name]
  )
}
