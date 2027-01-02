import { createTranslator } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
import { previewFeature } from '@/shared/testing/preview-features'
import { featureDestination } from './feature-presentation'
import type { FeatureFlagKey, FeatureFlagState } from '@/shared/contracts/feature-flags'

const t = createTranslator({ locale: 'en', messages: loadMessages('en'), namespace: 'platformFeatures' })

const feature = (key: FeatureFlagKey, overrides: Partial<FeatureFlagState> = {}): FeatureFlagState => ({
  ...previewFeature(key, 'automations', 'Feature description.'),
  ...overrides
})

describe('feature labels and links', () => {
  it.each([
    ['feature.docker', 'Open Docker', '/admin/docker'],
    ['feature.android', 'Android defaults', '/admin/android/defaults'],
    ['feature.workflows', 'Open workflows', '/automations/workflows'],
    ['feature.ai', 'Manage AI providers', '/admin/integrations/ai-providers'],
    ['feature.ocr', 'Connection settings', '/admin/integrations/ocr'],
    ['feature.external-devices', 'Open external devices', '/machines'],
    ['feature.image-builder', 'Open image builder', '/admin/docker/images/build'],
    ['feature.firewall', 'Open firewall', '/admin/networking/firewall'],
    ['feature.egress-gateways', 'Manage egress gateways', '/admin/networking/egress-gateways'],
    ['feature.agents', 'Manage agents', '/admin/hosts']
  ] as const)('links %s only while it is on', (key, label, href) => {
    expect(featureDestination(feature(key), t)).toEqual({ label, href })
    expect(featureDestination(feature(key, { enabled: false }), t)).toBeNull()
  })
})
