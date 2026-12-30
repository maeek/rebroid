import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createTranslator } from 'next-intl'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
import {
  previewFeatureImpactAction,
  refreshFeatureSupportAction,
  retryFeatureSynchronizationAction,
  updateFeatureFlagsAction
} from '@/server/orchestrator/settings/actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { previewFeature } from '@/shared/testing/preview-features'
import { renderWithLocale } from '@/test/i18n'
import { getEffectiveFeatureStatus } from './feature-status'
import { FeaturesPage, FeaturesPageLoading } from './features-page'
import type { FeatureFlagManifest } from '@/shared/contracts/feature-flags'

const t = createTranslator({ locale: 'en', messages: loadMessages('en'), namespace: 'platformFeatures' })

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
      'Resource limits'
    ])
  })

  it('shows the features that the console knows with their switches before the page has read them', () => {
    render(
      <FeatureFlagsProvider manifest={manifest}>
        <FeaturesPageLoading />
      </FeatureFlagsProvider>
    )
    expect(screen.getByText('OCR perception', { exact: true })).toBeVisible()
    expect(screen.getAllByRole('switch').length).toBeGreaterThan(0)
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

  it('lists features in groups with their management links', () => {
    render(<FeaturesPage initialManifest={manifest} />)

    expect(screen.queryByRole('button', { name: 'Filters' })).toBeNull()
    expect(within(screen.getByRole('region', { name: 'Automation' })).getByText('OCR perception')).toBeVisible()
    expect(
      within(screen.getByRole('region', { name: 'Devices and streaming' })).getByText('Virtual displays')
    ).toBeVisible()
    expect(screen.queryByText(/Configuration revision/)).toBeNull()
    expect(screen.getByRole('heading', { name: 'Features', level: 1 })).toBeVisible()
    const breadcrumb = screen.getByRole('navigation', { name: 'breadcrumb' })
    expect(within(breadcrumb).getByRole('link', { name: 'Administration' })).toBeVisible()
    expect(within(breadcrumb).getByTitle('Features')).toBeVisible()
    expect(within(breadcrumb).queryByRole('link', { name: 'Services' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Connection settings' })).toHaveAttribute('href', '/admin/integrations/ocr')
    expect(screen.getByRole('switch', { name: 'Enable Virtual displays' })).toBeVisible()
  })

  it('shows a status only when a feature is not in its normal state', () => {
    render(<FeaturesPage initialManifest={manifest} />)
    const automation = within(screen.getByRole('region', { name: 'Automation' }))
    expect(automation.queryByText('Active')).toBeNull()
    expect(automation.getByText('OCR-backed automation perception.')).toBeVisible()
    const devices = within(screen.getByRole('region', { name: 'Devices and streaming' }))
    expect(devices.getByText('Sync failed')).toBeVisible()
    expect(devices.getByText('The display service did not acknowledge the saved setting.')).toBeVisible()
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
    expect(screen.queryByRole('link', { name: 'Connection settings' })).toBeNull()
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

  it('hides links and switches for unsupported features', () => {
    render(
      <FeaturesPage
        initialManifest={{
          ...manifest,
          features: [
            {
              ...manifest.features[0],
              supported: false,
              support: { status: 'not_configured', message: 'OCR URL not configured. Set OCR_SIDECAR_BASE_URL.' },
              effective: false,
              enabled: false
            },
            manifest.features[1]
          ]
        }}
      />
    )
    expect(screen.queryByRole('switch', { name: /OCR perception/ })).toBeNull()
    const automation = within(screen.getByRole('region', { name: 'Automation' }))
    expect(automation.getByText('Unavailable', { exact: true })).toBeVisible()
    expect(automation.getByText('OCR URL not configured. Set OCR_SIDECAR_BASE_URL.')).toBeVisible()
    expect(automation.queryByRole('link', { name: 'Connection settings' })).toBeNull()
    expect(screen.getByRole('link', { name: 'View sessions' })).toBeVisible()
  })

  it('shows the Compose lines a feature needs, with those of the features it depends on while they are missing', async () => {
    const missing = (key: FeatureRow['key'], dependencies: FeatureRow['dependencies'] = []) =>
      createFeature({
        key,
        dependencies,
        supported: false,
        enabled: false,
        effective: false,
        support: { status: 'missing', message: 'Docker socket not found at /var/run/docker.sock.' }
      })
    render(
      <FeaturesPage
        initialManifest={{
          ...manifest,
          features: [
            missing('feature.docker'),
            missing('feature.container-workspaces', ['feature.docker']),
            createFeature({ key: 'feature.ocr' }),
            createFeature({ key: 'feature.ai' })
          ]
        }}
      />
    )
    expect(screen.getByRole('button', { name: 'Compose file for OCR perception' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Compose file for AI' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Documentation for AI, on GitHub' })).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: 'Set up Containers' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Set up Containers' }))
    const file = dialog.getByRole('group', { name: 'compose.override.yaml' })
    expect(file).toHaveTextContent('/var/run/docker.sock:/var/run/docker.sock')
    expect(file).toHaveTextContent('command: [firewall-agent]')
    expect(file).toHaveTextContent('command: [stream-relay]')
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
        '/admin/networking/egress-gateways'
      )
    })

    it('lists the devices that keep routing features on when turning them off is refused', async () => {
      vi.mocked(updateFeatureFlagsAction).mockResolvedValue(
        actionError({
          code: 'conflict',
          message: 'Set these devices to Direct first: Signal.',
          devices: [
            { id: 'app-signal', name: 'Signal' },
            { id: 'container-1', name: 'Research', kind: 'container' }
          ]
        })
      )
      render(<FeaturesPage initialManifest={{ ...manifest, features: [firewall, egress] }} />)

      fireEvent.click(screen.getByRole('switch', { name: 'Disable Firewall enforcement' }))

      const notice = await screen.findByText('Egress gateways are still in use')
      expect(notice).toBeVisible()
      expect(screen.getByRole('link', { name: 'Signal' })).toHaveAttribute(
        'href',
        '/machines/android/app-signal/network'
      )
      expect(screen.getByRole('link', { name: 'Research' })).toHaveAttribute('href', '/machines/containers/container-1')
      expect(screen.getByRole('switch', { name: 'Disable Firewall enforcement' })).toBeChecked()
    })

    it('shows what the orchestrator found missing, with a fallback when it says nothing', () => {
      const missing = {
        ...egress,
        supported: false,
        support: { status: 'not_configured' as const, message: 'Firewall agent socket not configured.' }
      }
      expect(getEffectiveFeatureStatus(missing, t).description).toBe('Firewall agent socket not configured.')
      expect(
        getEffectiveFeatureStatus({ ...missing, support: { status: 'missing', message: '' } }, t).description
      ).toBe('Not supported by this deployment.')
    })
  })

  describe('virtual machines', () => {
    const virtualMachines = createFeature({
      key: 'feature.virtual-machines',
      supported: true,
      enabled: false,
      effective: false,
      description: 'Adds the Virtual machines pages to Administration and Machines.'
    })

    it('is a plain toggle with no unavailable state and no Hosts link', () => {
      render(<FeaturesPage initialManifest={{ ...manifest, features: [virtualMachines] }} />)

      const row = screen.getByRole('region', { name: 'Usage' })
      expect(within(row).getByRole('switch')).not.toBeChecked()
      expect(within(row).queryByText('Unavailable')).toBeNull()
      expect(within(row).queryByText('No host is configured.')).toBeNull()
      expect(
        within(row)
          .getAllByRole('link')
          .map(link => link.textContent)
      ).toEqual(['Documentation'])
    })
  })

  describe('Docker and Android', () => {
    const docker = createFeature({ key: 'feature.docker', owner: 'docker', description: 'Docker administration.' })
    const android = createFeature({
      key: 'feature.android',
      owner: 'android-apps',
      description: 'Managed and external Android devices.',
      disablePolicy: 'stop_active',
      dependencies: ['feature.docker']
    })
    const usage = { ...manifest, features: [docker, android] }

    it('lists both under Usage and names an engine that does not answer', () => {
      render(
        <FeaturesPage
          initialManifest={{
            ...usage,
            features: [
              {
                ...docker,
                support: { status: 'unreachable', message: 'Docker socket found, but the engine is not responding.' }
              },
              android
            ]
          }}
        />
      )
      const region = within(screen.getByRole('region', { name: 'Usage' }))
      expect(region.getByText('Docker', { exact: true })).toBeVisible()
      expect(region.getByText('Android', { exact: true })).toBeVisible()
      expect(region.getByText('Not responding')).toBeVisible()
      expect(region.getByText('Docker socket found, but the engine is not responding.')).toBeVisible()
    })

    it('asks before turning off Docker when Android devices would stop, then turns it off', async () => {
      vi.mocked(previewFeatureImpactAction).mockResolvedValue(
        actionOk({
          revision: 7,
          features: ['feature.docker', 'feature.android'],
          impacts: [{ feature: 'feature.android', items: [{ kind: 'managed-device', count: 2 }] }]
        })
      )
      vi.mocked(updateFeatureFlagsAction).mockResolvedValue(
        actionOk({
          revision: 8,
          features: [
            { ...docker, enabled: false, effective: false },
            { ...android, enabled: false, effective: false, syncStatus: 'pending' }
          ]
        })
      )
      render(<FeaturesPage initialManifest={usage} />)

      fireEvent.click(screen.getByRole('switch', { name: 'Disable Docker' }))
      const dialog = await screen.findByRole('dialog', { name: 'Turn off Docker?' })
      expect(within(dialog).getByText('Also turns off: Android.')).toBeVisible()
      expect(within(dialog).getByText('Stops 2 devices and removes their containers and networks.')).toBeVisible()
      expect(updateFeatureFlagsAction).not.toHaveBeenCalled()

      fireEvent.click(within(dialog).getByRole('button', { name: 'Turn off' }))
      await waitFor(() =>
        expect(updateFeatureFlagsAction).toHaveBeenCalledWith({
          revision: 7,
          changes: [{ key: 'feature.docker', enabled: false }]
        })
      )
      expect(await screen.findByText('Saved. Stopping and removing what it ran.')).toBeVisible()
    })

    it('says before turning off containers that they stop and which files stay', async () => {
      const containers = createFeature({
        key: 'feature.container-workspaces',
        owner: 'container-workspaces',
        disablePolicy: 'stop_active'
      })
      vi.mocked(previewFeatureImpactAction).mockResolvedValue(
        actionOk({
          revision: 7,
          features: ['feature.container-workspaces'],
          impacts: [{ feature: 'feature.container-workspaces', items: [{ kind: 'container-workspace', count: 2 }] }]
        })
      )
      render(<FeaturesPage initialManifest={{ ...manifest, features: [containers] }} />)

      fireEvent.click(screen.getByRole('switch', { name: 'Disable Containers' }))
      const dialog = await screen.findByRole('dialog', { name: 'Turn off Containers?' })
      expect(within(dialog).getByText(/^Stops 2 containers\. Files stay in those that keep them/)).toBeVisible()
      expect(updateFeatureFlagsAction).not.toHaveBeenCalled()
    })

    it('turns off without asking when nothing would stop', async () => {
      vi.mocked(previewFeatureImpactAction).mockResolvedValue(
        actionOk({ revision: 7, features: ['feature.android'], impacts: [] })
      )
      vi.mocked(updateFeatureFlagsAction).mockResolvedValue(
        actionOk({ revision: 8, features: [docker, { ...android, enabled: false, effective: false }] })
      )
      render(<FeaturesPage initialManifest={usage} />)

      fireEvent.click(screen.getByRole('switch', { name: 'Disable Android' }))
      await waitFor(() => expect(updateFeatureFlagsAction).toHaveBeenCalled())
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    it('retries a teardown that failed', async () => {
      const failed = { ...android, enabled: false, effective: false, syncStatus: 'failed' as const }
      vi.mocked(retryFeatureSynchronizationAction).mockResolvedValue(
        actionOk({ ...usage, features: [docker, { ...failed, syncStatus: 'pending' }] })
      )
      render(<FeaturesPage initialManifest={{ ...usage, features: [docker, failed] }} />)

      expect(screen.getByText('Sync failed')).toBeVisible()
      fireEvent.click(screen.getByRole('button', { name: 'Retry turning off Android' }))
      await waitFor(() => expect(retryFeatureSynchronizationAction).toHaveBeenCalledWith('feature.android'))
      expect(await screen.findByText('Turning off…')).toBeVisible()
    })

    it('checks support again on request', async () => {
      vi.mocked(refreshFeatureSupportAction).mockResolvedValue(actionOk(usage))
      render(<FeaturesPage initialManifest={usage} />)
      fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
      await waitFor(() => expect(refreshFeatureSupportAction).toHaveBeenCalledOnce())
    })
  })
})
