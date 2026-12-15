import { useTranslations } from 'next-intl'
import { serviceHealthState, type DisplayServiceHealth } from '@/shared/model/diagnostics/service-health'

/** `serviceHealthState` with its label, and the description of an unchecked service, in the active language. */
export const useServiceHealthState = () => {
  const t = useTranslations('sharedModel.serviceHealth')
  return (health?: DisplayServiceHealth) => {
    const state = serviceHealthState(health)
    return {
      ...state,
      label: t(state.status),
      description: health ? state.description : t('unknownDescription')
    }
  }
}
