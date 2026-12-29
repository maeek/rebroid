import { useTranslations } from 'next-intl'
import { asDynamicTranslator } from '@/i18n/dynamic-translator'
import type { ErrorTranslator } from '@/lib/error-utils'
import type { ActionError } from '@/shared/actions/action-result'

/** A pull the page could not follow to the end; the notice explains it in the active language. */
export const unconfirmedImagePull: ActionError = {
  message: 'Refresh the image list before retrying. The pull may still be running.',
  messageKey: 'platform.imagePull.unconfirmedMessage',
  code: 'upstream_unavailable',
  requestId: ''
}

/** Why a pull failed, in the active language. */
export const useImagePullFailure = () => {
  const t = useTranslations('platform.imagePull')
  const tAll: ErrorTranslator = useTranslations()
  return (failure: ActionError) => {
    // Only the local sentinel means the pull is unconfirmed; a real upstream failure shows its own message.
    const unconfirmed = failure.messageKey === unconfirmedImagePull.messageKey
    let description = failure.message
    if (failure.messageKey && tAll.has(failure.messageKey))
      description = asDynamicTranslator(tAll)(failure.messageKey, failure.messageValues)
    return { unconfirmed, title: t(unconfirmed ? 'unconfirmedTitle' : 'failedTitle'), description }
  }
}
