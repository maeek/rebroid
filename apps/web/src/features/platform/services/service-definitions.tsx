import type { ReactNode } from 'react'
import { IconShield, IconTextRecognition } from '@tabler/icons-react'
import { isOptionalServiceVisible } from '@/shared/model/diagnostics/service-health'
import type { ServiceHealth } from '@/shared/contracts/diagnostics'
import type { FeatureFlagKey, FeatureFlagState } from '@/shared/contracts/feature-flags'
import type { OptionalServicesUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import type { useTranslations } from 'next-intl'

export type ServiceId = keyof OptionalServicesUiSettings
export type ServicesTranslator = ReturnType<typeof useTranslations<'platformServices'>>

/** Titles and descriptions are under `platformServices.optional.<id>`. */
export const serviceMeta: Record<
  ServiceId,
  {
    page: '/admin/integrations/ocr' | '/admin/networking/firewall'
    icon: ReactNode
    endpointPlaceholder: string
    featureKey: FeatureFlagKey
  }
> = {
  ocr: {
    featureKey: 'feature.ocr',
    page: '/admin/integrations/ocr',
    icon: <IconTextRecognition className='size-5' />,
    endpointPlaceholder: 'http://ocr-sidecar:4300'
  },
  firewall: {
    featureKey: 'feature.firewall',
    page: '/admin/networking/firewall',
    icon: <IconShield className='size-5' />,
    endpointPlaceholder: '/run/rebroid-firewall/agent.sock'
  }
}

export const serviceDetails = (services: OptionalServicesUiSettings, id: ServiceId, t: ServicesTranslator) => {
  if (id === 'ocr') {
    const ocr = services.ocr
    return t('optional.ocr.summary', { language: ocr.language, minConfidence: ocr.minConfidence })
  }

  return t('optional.firewall.summary')
}

const serviceIds = ['ocr', 'firewall'] satisfies ServiceId[]

export const visibleOptionalServiceIds = (
  getFeature: (key: FeatureFlagKey) => FeatureFlagState | undefined,
  health?: Partial<Record<ServiceId, ServiceHealth>>
) => serviceIds.filter(id => isOptionalServiceVisible(getFeature(serviceMeta[id].featureKey), health?.[id]))
