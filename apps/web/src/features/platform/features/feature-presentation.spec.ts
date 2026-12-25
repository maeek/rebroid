import { createTranslator } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
import { featureDestination, featureLabel, groupFeaturesForDisplay } from './feature-presentation'
import type { FeatureFlagKey, FeatureFlagState } from '@/shared/contracts/feature-flags'

const t = createTranslator({ locale: 'en', messages: loadMessages('en'), namespace: 'platformFeatures' })

const feature = (key: FeatureFlagKey, overrides: Partial<FeatureFlagState> = {}): FeatureFlagState => ({
  key,
  owner: 'automations',
  description: 'Feature description.',
  revision: 1,
  control: 'runtime',
  mutable: true,
  enabled: true,
  supported: true,
  support: { status: 'available', message: '' },
  effective: true,
  syncStatus: 'applied',
  syncErrorCode: null,
  disablePolicy: 'block_new',
  lifecycle: 'permanent',
  removalCondition: null,
  dependencies: [],
  conflicts: [],
  ...overrides
})

const groupsOf = (keys: readonly FeatureFlagKey[]) =>
  groupFeaturesForDisplay(
    keys.map(key => feature(key)),
    t
  ).map(group => [group.id, group.features.map(({ key }) => key)])

describe('feature groups', () => {
  it('lists every feature in its group, in display order', () => {
    expect(
      groupsOf([
        'feature.resource-quota',
        'feature.remote-desktops',
        'feature.container-workspaces',
        'feature.virtual-machines',
        'feature.egress-gateways',
        'feature.external-devices',
        'feature.firewall',
        'feature.display-webrtc',
        'feature.image-builder',
        'feature.display-virtual',
        'feature.ocr',
        'feature.ai',
        'feature.workflows',
        'feature.android',
        'feature.docker'
      ])
    ).toEqual([
      [
        'usage',
        [
          'feature.docker',
          'feature.android',
          'feature.virtual-machines',
          'feature.container-workspaces',
          'feature.remote-desktops'
        ]
      ],
      ['automation', ['feature.workflows', 'feature.ai', 'feature.ocr']],
      ['devices', ['feature.display-virtual', 'feature.display-webrtc', 'feature.external-devices']],
      ['platform', ['feature.image-builder', 'feature.firewall', 'feature.egress-gateways', 'feature.resource-quota']]
    ])
  })

  it('leaves out empty groups and lists a feature it does not know last, under Other', () => {
    const unknown = 'feature.from-a-newer-orchestrator' as FeatureFlagKey
    expect(groupsOf([unknown, 'feature.ocr'])).toEqual([
      ['automation', ['feature.ocr']],
      ['other', [unknown]]
    ])
  })
})

describe('feature labels and links', () => {
  it('names a feature', () => {
    expect(featureLabel('feature.egress-gateways', t)).toBe('Egress gateways')
  })

  it.each([
    ['feature.docker', 'Open Docker', '/admin/docker'],
    ['feature.android', 'Android defaults', '/admin/android/defaults'],
    ['feature.workflows', 'Open workflows', '/automations/workflows'],
    ['feature.ai', 'Manage AI providers', '/admin/integrations/ai-providers'],
    ['feature.ocr', 'Connection settings', '/admin/integrations/ocr'],
    ['feature.external-devices', 'Open external devices', '/machines'],
    ['feature.image-builder', 'Open image builder', '/admin/docker/images/build'],
    ['feature.firewall', 'Open firewall', '/admin/networking/firewall'],
    ['feature.egress-gateways', 'Manage egress gateways', '/admin/networking/egress-gateways']
  ] as const)('links %s only while it is on', (key, label, href) => {
    expect(featureDestination(feature(key), t)).toEqual({ label, href })
    expect(featureDestination(feature(key, { enabled: false }), t)).toBeNull()
  })

  it.each([
    ['feature.display-virtual', 'View sessions', '/admin/android/display'],
    ['feature.display-webrtc', 'View sessions', '/admin/android/display'],
    ['feature.resource-quota', 'Manage users', '/admin/security/users']
  ] as const)('links %s also while it is off, but not when it is unsupported', (key, label, href) => {
    expect(featureDestination(feature(key, { enabled: false }), t)).toEqual({ label, href })
    expect(featureDestination(feature(key, { supported: false }), t)).toBeNull()
  })

  it('has no link for virtual machines', () => {
    expect(featureDestination(feature('feature.virtual-machines'), t)).toBeNull()
  })
})
