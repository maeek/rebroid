import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { updateFeatureFlagsAction } from '@/server/orchestrator/settings/actions'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { previewFeature } from '@/shared/testing/preview-features'
import { FeaturesPage, FeaturesPageLoading } from './features-page'
import type { FeatureFlagManifest } from '@/shared/contracts/feature-flags'

const refresh = vi.fn()

vi.mock('next/navigation', () => ({
  unstable_rethrow: vi.fn(),
  usePathname: () => '/',
  useRouter: () => ({ refresh })
}))

vi.mock('@/server/orchestrator/settings/actions', () => ({
  updateFeatureFlagsAction: vi.fn(),
  previewFeatureImpactAction: vi.fn(),
  refreshFeatureSupportAction: vi.fn(),
  retryFeatureSynchronizationAction: vi.fn()
}))

type FeatureRow = FeatureFlagManifest['features'][number]

const createFeature = (overrides: Partial<FeatureRow> & Pick<FeatureRow, 'key'>): FeatureRow => ({
  ...previewFeature(overrides.key, 'automations', 'Feature description.'),
  revision: 7,
  ...overrides
})

const manifest: FeatureFlagManifest = {
  revision: 7,
  features: [
    createFeature({
      key: 'feature.ocr',
      description: 'OCR-backed automation perception.'
    }),
    createFeature({
      key: 'feature.display-virtual',
      owner: 'display',
      description: 'Extra virtual displays in the device viewer.',
      enabled: false,
      effective: false,
      syncStatus: 'failed'
    })
  ]
}

describe('FeaturesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('has no controls while no feature is known', () => {
    render(
      <FeatureFlagsProvider manifest={null}>
        <FeaturesPageLoading />
      </FeatureFlagsProvider>
    )
    expect(screen.getByRole('heading', { name: 'Features', level: 1 })).toBeVisible()
    expect(screen.queryByRole('switch')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Filters' })).toBeNull()
    expect(screen.queryByText(/Configuration revision/)).toBeNull()
    expect(updateFeatureFlagsAction).not.toHaveBeenCalled()
  })

  it('names the direction of a pending display change and links to the display service', () => {
    render(
      <FeaturesPage
        initialManifest={{
          ...manifest,
          features: [
            createFeature({
              key: 'feature.display-webrtc',
              owner: 'display',
              enabled: false,
              effective: true,
              syncStatus: 'pending'
            })
          ]
        }}
      />
    )
    expect(screen.getByText('Turning off…')).toBeVisible()
    expect(screen.getByText('1 change is waiting for the managed display service')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Open display service' })).toHaveAttribute('href', '/admin/android/display')
  })
})
