import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createTranslator } from 'next-intl'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
import { updateFeatureFlagsAction } from '@/server/orchestrator/settings/actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { renderWithLocale } from '@/test/i18n'
import { getEffectiveFeatureStatus } from './feature-status'
import { FeaturesPage, FeaturesPageLoading } from './features-page'
import type { FeatureFlagManifest } from '@/shared/contracts/feature-flags'

const t = createTranslator({ locale: 'en', messages: loadMessages('en'), namespace: 'platformFeatures' })

const refresh = vi.fn()

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh })
}))

vi.mock('@/server/orchestrator/settings/actions', () => ({
  updateFeatureFlagsAction: vi.fn()
}))

type FeatureRow = FeatureFlagManifest['features'][number]

const createFeature = (overrides: Partial<FeatureRow> & Pick<FeatureRow, 'key'>): FeatureRow => ({
  owner: 'automations',
  revision: 7,
  description: 'Feature description.',
  control: 'runtime',
  mutable: true,
  enabled: true,
  supported: true,
  effective: true,
  syncStatus: 'applied',
  disablePolicy: 'block_new',
  lifecycle: 'permanent',
  removalCondition: null,
  dependencies: [],
  conflicts: [],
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
      control: 'deployment',
      mutable: false,
      enabled: false,
      effective: false,
      syncStatus: 'restart_required'
    })
  ]
}

describe('FeaturesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it.each(['ready', 'loading'] as const)('groups related features in the initial %s list', state => {
    const keys = [
      'feature.ocr',
      'feature.firewall',
      'feature.egress-gateways',
      'feature.image-builder',
      'feature.display-virtual',
      'feature.ai',
      'feature.workflows',
      'feature.resource-quota',
      'feature.external-devices',
      'feature.display-webrtc'
    ] as const
    const unorderedManifest = { ...manifest, features: keys.map(key => createFeature({ key })) }
    render(
      <FeatureFlagsProvider manifest={unorderedManifest}>
        {state === 'loading' ? <FeaturesPageLoading /> : <FeaturesPage initialManifest={unorderedManifest} />}
      </FeatureFlagsProvider>
    )

    expect(screen.getAllByTitle(/^feature\./).map(name => name.textContent)).toEqual([
      'Workflows',
      'AI',
      'OCR perception',
      'Virtual displays',
      'WebRTC streaming',
      'External devices',
      'Image builder',
      'Firewall enforcement',
      'Egress gateways',
      'Resource quota'
    ])
  })

  it('keeps known feature names and descriptions while hiding controls during loading', () => {
    render(
      <FeatureFlagsProvider manifest={manifest}>
        <FeaturesPageLoading />
      </FeatureFlagsProvider>
    )
    expect(screen.getByText('OCR perception', { exact: true })).toBeVisible()
    expect(screen.getByText('Extra virtual displays in the device viewer.')).toBeVisible()
    expect(screen.queryByRole('switch')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Filters' })).toBeNull()
    expect(screen.queryByText(/Configuration revision/)).toBeNull()
    expect(updateFeatureFlagsAction).not.toHaveBeenCalled()
  })

  it('lists features in groups with their management links', () => {
    render(<FeaturesPage initialManifest={manifest} />)

    expect(screen.queryByRole('button', { name: 'Filters' })).toBeNull()
    expect(within(screen.getByRole('region', { name: 'Automation' })).getByText('OCR perception')).toBeVisible()
    expect(
      within(screen.getByRole('region', { name: 'Devices and streaming' })).getByText('Virtual displays')
    ).toBeVisible()
    expect(screen.queryByText(/Configuration revision/)).toBeNull()
    expect(screen.getByRole('heading', { name: 'Feature management', level: 1 })).toBeVisible()
    const breadcrumb = screen.getByRole('navigation', { name: 'breadcrumb' })
    expect(within(breadcrumb).getByRole('link', { name: 'Administration' })).toBeVisible()
    expect(within(breadcrumb).getByTitle('Feature management')).toBeVisible()
    expect(within(breadcrumb).queryByRole('link', { name: 'Services' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Connection settings' })).toHaveAttribute('href', '/platform/ocr')
    expect(screen.getByRole('switch', { name: 'Enable Virtual displays' })).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByText(/Set by the deployment\./)).toBeVisible()
  })

  it('shows a status only when a feature is not in its normal state', () => {
    render(<FeaturesPage initialManifest={manifest} />)
    const automation = within(screen.getByRole('region', { name: 'Automation' }))
    expect(automation.queryByText('Active')).toBeNull()
    expect(automation.getByText('OCR-backed automation perception.')).toBeVisible()
    const devices = within(screen.getByRole('region', { name: 'Devices and streaming' }))
    expect(devices.getByText('Restart required')).toBeVisible()
    expect(devices.getByText(/A service restart is required to apply this state\./)).toBeVisible()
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
    expect(screen.getByRole('link', { name: 'Open display service' })).toHaveAttribute('href', '/platform/casting')
  })

  it('counts pending display changes with Polish plural forms', () => {
    const pending = (key: FeatureRow['key']) =>
      createFeature({ key, owner: 'display', enabled: false, effective: true, syncStatus: 'pending' })
    renderWithLocale(
      <FeaturesPage
        initialManifest={{
          ...manifest,
          features: [pending('feature.display-webrtc'), pending('feature.display-virtual')]
        }}
      />,
      'pl'
    )
    expect(screen.getByText('2 zmiany czekają na zarządzaną usługę wyświetlania')).toBeVisible()
    expect(screen.getAllByText('Wyłączanie…')).toHaveLength(2)
    expect(screen.getByRole('region', { name: 'Urządzenia i strumieniowanie' })).toBeVisible()
  })

  it.each([
    [{ supported: false }, 'Unavailable'],
    [{ syncStatus: 'failed' }, 'Sync failed'],
    [{ syncStatus: 'restart_required' }, 'Restart required'],
    [{ owner: 'display', syncStatus: 'pending', effective: false }, 'Turning on…'],
    [{ owner: 'display', syncStatus: 'pending', enabled: false }, 'Turning off…'],
    [{ enabled: false, effective: false }, 'Off'],
    [{ effective: true }, 'Active'],
    [{ effective: false, syncStatus: 'pending' }, 'Applying']
  ] as Array<[Partial<FeatureRow>, string]>)('maps effective status %o to %s', (overrides, label) => {
    expect(getEffectiveFeatureStatus(createFeature({ key: 'feature.ocr', ...overrides }), t).label).toBe(label)
  })

  it('updates a mutable feature from its switch', async () => {
    const updatedManifest: FeatureFlagManifest = {
      revision: 8,
      features: [{ ...manifest.features[0], revision: 8, enabled: false, effective: false }]
    }
    vi.mocked(updateFeatureFlagsAction).mockResolvedValue(actionOk(updatedManifest))

    render(<FeaturesPage initialManifest={{ ...manifest, features: [manifest.features[0]] }} />)

    fireEvent.click(screen.getByRole('switch', { name: 'Disable OCR perception' }))

    expect(screen.getByRole('switch', { name: 'Disable OCR perception' })).toHaveAccessibleDescription('Saving…')

    await waitFor(() => {
      expect(updateFeatureFlagsAction).toHaveBeenCalledWith({
        revision: 7,
        changes: [{ key: 'feature.ocr', enabled: false }]
      })
    })
    expect(refresh).toHaveBeenCalledOnce()
    expect(screen.getByRole('switch', { name: 'Enable OCR perception' })).not.toBeChecked()
    expect(within(screen.getByRole('region', { name: 'Automation' })).queryByRole('link')).toBeNull()
    expect(screen.queryByText(/Configuration revision/)).toBeNull()
  })

  it('does not overwrite a completed toggle with an older refreshed manifest', async () => {
    vi.mocked(updateFeatureFlagsAction).mockResolvedValueOnce(
      actionOk({
        revision: 8,
        features: [{ ...manifest.features[0], revision: 8, enabled: false, effective: false }]
      })
    )
    const { rerender } = render(<FeaturesPage initialManifest={{ ...manifest, features: [manifest.features[0]] }} />)
    fireEvent.click(screen.getByRole('switch', { name: 'Disable OCR perception' }))
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Enable OCR perception' })).not.toBeChecked())
    rerender(<FeaturesPage initialManifest={structuredClone(manifest)} />)
    expect(screen.getByRole('switch', { name: 'Enable OCR perception' })).not.toBeChecked()
    vi.mocked(updateFeatureFlagsAction).mockResolvedValueOnce(
      actionOk({
        revision: 9,
        features: [{ ...manifest.features[0], revision: 9 }]
      })
    )
    fireEvent.click(screen.getByRole('switch', { name: 'Enable OCR perception' }))
    await waitFor(() =>
      expect(updateFeatureFlagsAction).toHaveBeenLastCalledWith({
        revision: 8,
        changes: [{ key: 'feature.ocr', enabled: true }]
      })
    )
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Disable OCR perception' })).toBeChecked())
  })

  it('hides links and switches for unsupported features and keeps deployment-managed switches read-only', () => {
    render(
      <FeaturesPage
        initialManifest={{
          ...manifest,
          features: [
            { ...manifest.features[0], supported: false, effective: false, enabled: false },
            manifest.features[1]
          ]
        }}
      />
    )
    expect(screen.queryByRole('switch', { name: /OCR perception/ })).toBeNull()
    fireEvent.click(screen.getByRole('switch', { name: 'Enable Virtual displays' }))
    expect(updateFeatureFlagsAction).not.toHaveBeenCalled()
    const automation = within(screen.getByRole('region', { name: 'Automation' }))
    expect(automation.getByText('Unavailable', { exact: true })).toBeVisible()
    expect(automation.getByText('Its service is not installed in this deployment.')).toBeVisible()
    expect(automation.queryByRole('link')).toBeNull()
    expect(screen.getByRole('link', { name: 'View sessions' })).toBeVisible()
  })

  it('keeps the requested value on failure and retries using a refreshed revision', async () => {
    vi.mocked(updateFeatureFlagsAction).mockRejectedValueOnce(new Error('Configuration changed'))
    const { rerender } = render(<FeaturesPage initialManifest={{ ...manifest, features: [manifest.features[0]] }} />)
    fireEvent.click(screen.getByRole('switch', { name: 'Disable OCR perception' }))
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce())
    expect(screen.getByRole('switch', { name: 'Disable OCR perception' })).toBeChecked()
    const fresh = { ...manifest, revision: 8, features: [{ ...manifest.features[0], revision: 8 }] }
    rerender(<FeaturesPage initialManifest={fresh} />)
    vi.mocked(updateFeatureFlagsAction).mockResolvedValue(
      actionOk({
        ...fresh,
        revision: 9,
        features: [{ ...fresh.features[0], enabled: false, effective: false }]
      })
    )
    fireEvent.click(screen.getByRole('switch', { name: 'Disable OCR perception' }))
    await waitFor(() =>
      expect(updateFeatureFlagsAction).toHaveBeenLastCalledWith({
        revision: 8,
        changes: [{ key: 'feature.ocr', enabled: false }]
      })
    )
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Enable OCR perception' })).not.toBeChecked())
  })

  describe('feature dependencies', () => {
    const firewall = createFeature({ key: 'feature.firewall', owner: 'network-policy' })
    const egress = createFeature({
      key: 'feature.egress-gateways',
      owner: 'network-policy',
      description: 'Route device internet traffic through VPN containers on the host.',
      dependencies: ['feature.firewall']
    })

    it('names the feature a dependency needs and keeps it off while that dependency is off', () => {
      render(
        <FeaturesPage
          initialManifest={{
            ...manifest,
            features: [
              { ...firewall, enabled: false, effective: false },
              { ...egress, enabled: false, effective: false }
            ]
          }}
        />
      )
      const platform = within(screen.getByRole('region', { name: 'Platform' }))
      expect(platform.getByText('Requires Firewall enforcement.')).toBeVisible()
      const egressSwitch = platform.getByRole('switch', { name: 'Enable Egress gateways' })
      expect(egressSwitch).toHaveAttribute('aria-disabled', 'true')
      fireEvent.click(egressSwitch)
      expect(updateFeatureFlagsAction).not.toHaveBeenCalled()
      expect(platform.getByRole('switch', { name: 'Enable Firewall enforcement' })).not.toHaveAttribute(
        'aria-disabled',
        'true'
      )
    })

    it('turns off a feature alone and shows the dependents the orchestrator turned off with it', async () => {
      vi.mocked(updateFeatureFlagsAction).mockResolvedValue(
        actionOk({
          revision: 8,
          features: [
            { ...firewall, revision: 8, enabled: false, effective: false },
            { ...egress, revision: 8, enabled: false, effective: false }
          ]
        })
      )
      render(<FeaturesPage initialManifest={{ ...manifest, features: [firewall, egress] }} />)
      expect(screen.queryByText('Requires Firewall enforcement.')).toBeNull()

      fireEvent.click(screen.getByRole('switch', { name: 'Disable Firewall enforcement' }))

      await waitFor(() =>
        expect(updateFeatureFlagsAction).toHaveBeenCalledWith({
          revision: 7,
          changes: [{ key: 'feature.firewall', enabled: false }]
        })
      )
      await waitFor(() =>
        expect(screen.getByRole('switch', { name: 'Enable Egress gateways' })).toHaveAttribute('aria-disabled', 'true')
      )
    })

    it('links an enabled Egress gateways feature to its management page', () => {
      render(<FeaturesPage initialManifest={{ ...manifest, features: [firewall, egress] }} />)
      expect(screen.getByRole('link', { name: 'Manage egress gateways' })).toHaveAttribute(
        'href',
        '/security/egress-gateways'
      )
    })

    it('lists the devices that keep routing features on when turning them off is refused', async () => {
      vi.mocked(updateFeatureFlagsAction).mockResolvedValue(
        actionError({
          code: 'conflict',
          message: 'Set these devices to Direct first: Signal.',
          devices: [{ id: 'app-signal', name: 'Signal' }]
        })
      )
      render(<FeaturesPage initialManifest={{ ...manifest, features: [firewall, egress] }} />)

      fireEvent.click(screen.getByRole('switch', { name: 'Disable Firewall enforcement' }))

      const notice = await screen.findByText('Devices still use egress gateways')
      expect(notice).toBeVisible()
      expect(screen.getByRole('link', { name: 'Signal' })).toHaveAttribute(
        'href',
        '/machines/android/app-signal?view=network'
      )
      expect(screen.getByRole('switch', { name: 'Disable Firewall enforcement' })).toBeChecked()
    })

    it('reports that its service is missing when the firewall agent is not installed', () => {
      expect(getEffectiveFeatureStatus({ ...egress, supported: false }, t).description).toBe(
        'Its service is not installed in this deployment.'
      )
    })
  })

  describe('virtual machines without a host', () => {
    const unsupported = createFeature({
      key: 'feature.virtual-machines',
      supported: false,
      enabled: false,
      effective: false,
      description: 'Virtual machines on libvirt hosts.'
    })

    it('says no host is configured and links to Hosts', () => {
      render(<FeaturesPage initialManifest={{ ...manifest, features: [unsupported] }} />)

      const row = screen.getByRole('region', { name: 'Devices and streaming' })
      expect(within(row).getByText('Unavailable')).toBeVisible()
      expect(within(row).getByText('No host is configured.')).toBeVisible()
      expect(within(row).getByRole('link', { name: /Open hosts/ })).toHaveAttribute('href', '/virtual-machines/hosts')
      expect(within(row).queryByRole('switch')).toBeNull()
    })

    it('says it in Polish', () => {
      renderWithLocale(<FeaturesPage initialManifest={{ ...manifest, features: [unsupported] }} />, 'pl')

      const row = screen.getByRole('region', { name: /Urządzenia/ })
      expect(within(row).getByText('Nie skonfigurowano żadnego hosta.')).toBeVisible()
      expect(within(row).getByRole('link', { name: /Otwórz hosty/ })).toHaveAttribute('href', '/virtual-machines/hosts')
    })

    it('shows the switch and no Hosts link once a host makes the feature supported', () => {
      render(
        <FeaturesPage
          initialManifest={{
            ...manifest,
            features: [{ ...unsupported, supported: true, enabled: true, effective: true }]
          }}
        />
      )

      const row = screen.getByRole('region', { name: 'Devices and streaming' })
      expect(within(row).getByRole('switch')).toBeChecked()
      expect(within(row).queryByRole('link')).toBeNull()
    })
  })
})
