import type { ReactElement, ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import AndroidDefaultsPage from '@/app/(protected)/(standard)/admin/(area)/android/defaults/page'
import CastingPage from '@/app/(protected)/(standard)/admin/(area)/android/display/page'
import ExternalAdbPage from '@/app/(protected)/(standard)/admin/(area)/android/external-devices/page'
import ViewerDefaultsPage from '@/app/(protected)/(standard)/admin/(area)/android/viewer/page'
import HostLayout from '@/app/(protected)/(standard)/admin/(area)/hosts/[hostId]/(host)/layout'
import HostsPage from '@/app/(protected)/(standard)/admin/(area)/hosts/page'
import ZonesPage from '@/app/(protected)/(standard)/admin/(area)/hosts/zones/page'
import OcrPage from '@/app/(protected)/(standard)/admin/(area)/integrations/ocr/page'
import FirewallPage from '@/app/(protected)/(standard)/admin/(area)/networking/firewall/page'
import RemoteDesktopSettingsPage from '@/app/(protected)/(standard)/admin/(area)/networking/remote-desktops/page'
import RawMachinesPage from '@/app/(protected)/(standard)/admin/(area)/virtual-machines/machines/page'
import NetworksPage from '@/app/(protected)/(standard)/admin/(area)/virtual-machines/networks/page'
import StoragePoolLayout from '@/app/(protected)/(standard)/admin/(area)/virtual-machines/storage-pools/[hostId]/[poolUuid]/(pool)/layout'
import StoragePoolsPage from '@/app/(protected)/(standard)/admin/(area)/virtual-machines/storage-pools/page'
import WorkspaceTemplatePage from '@/app/(protected)/(standard)/admin/(area)/workspaces/templates/[id]/page'
import NewWorkspaceTemplatePage from '@/app/(protected)/(standard)/admin/(area)/workspaces/templates/new/page'
import WorkspaceTemplatesPage from '@/app/(protected)/(standard)/admin/(area)/workspaces/templates/page'
import ManagedDeviceLayout from '@/app/(protected)/(standard)/machines/android/[slug]/layout'
import ExternalDeviceLayout from '@/app/(protected)/(standard)/machines/external/layout'
import DeviceViewerPage from '@/app/(protected)/viewer/devices/[id]/page'
import { ApplicationViewerRouteLayout } from '@/features/applications/pages/application-viewer/page-layout.server'
import { DisplayViewerPageEntry } from '@/features/applications/pages/display-viewer/page-entry'
import { NewTemplatePage, TemplatePage } from '@/features/container-workspaces/templates/template-pages'
import { TemplatesPage } from '@/features/container-workspaces/templates/templates-page'
import ConsoleDefaultsPageEntry from '@/features/platform/pages/console-defaults/page-entry'
import { FirewallPageEntry } from '@/features/platform/pages/firewall/page-entry'
import { OcrPageEntry } from '@/features/platform/pages/ocr/page-entry'
import { RemoteDesktopSettingsPageEntry } from '@/features/platform/pages/remote-desktop-settings/page-entry'
import { CastingPageEntry } from '@/features/settings/casting/pages/casting/page-entry'
import { ExternalAdbPageEntry } from '@/features/settings/casting/pages/external-adb/page-entry'
import PlatformRuntimePageEntry from '@/features/settings/orchestrator/pages/platform-runtime/page-entry'
import { NetworksPageEntry } from '@/features/virtual-machines/admin/networks-page-entry'
import { RawMachinesPageEntry } from '@/features/virtual-machines/admin/raw-machines-page-entry'
import { StoragePoolsPageEntry } from '@/features/virtual-machines/admin/storage-pools-page-entry'
import { VolumesPageEntry } from '@/features/virtual-machines/admin/volumes-page-entry'
import { HostPageEntry } from '@/features/virtual-machines/hosts/host-page-entry'
import { HostsPageEntry } from '@/features/virtual-machines/hosts/hosts-page-entry'
import { ZonesPageEntry } from '@/features/virtual-machines/zones/zones-page-entry'
import { orchestratorSettingsClient } from '@/server/orchestrator/settings/client'
import { clearFeatureManifest } from '@/server/orchestrator/settings/feature-manifest-cache'
import { previewFeature } from '@/shared/testing/preview-features'
import type { FeatureFlagManifest, FeatureFlagState } from '@/shared/contracts/feature-flags'

vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('not-found')
  })
}))
vi.mock('@/server/orchestrator/settings/client', () => ({ orchestratorSettingsClient: { getFeatures: vi.fn() } }))
vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: vi.fn(), requireAdmin: vi.fn() }))
vi.mock('next/server', () => ({ connection: vi.fn() }))
vi.mock('@/features/virtual-machines/hosts/hosts-page-entry', () => ({ HostsPageEntry: () => null }))
vi.mock('@/features/virtual-machines/zones/zones-page-entry', () => ({ ZonesPageEntry: () => null }))
vi.mock('@/features/virtual-machines/hosts/host-page-entry', () => ({ HostPageEntry: () => null }))
vi.mock('@/features/virtual-machines/admin/raw-machines-page-entry', () => ({ RawMachinesPageEntry: () => null }))
vi.mock('@/features/virtual-machines/admin/networks-page-entry', () => ({ NetworksPageEntry: () => null }))
vi.mock('@/features/virtual-machines/admin/storage-pools-page-entry', () => ({ StoragePoolsPageEntry: () => null }))
vi.mock('@/features/virtual-machines/admin/volumes-page-entry', () => ({ VolumesPageEntry: () => null }))
vi.mock('@/features/container-workspaces/templates/page-data.server', () => ({
  getTemplateOptions: vi.fn(async () => ({})),
  getTemplatesPageData: vi.fn(async () => ({}))
}))
vi.mock('@/features/container-workspaces/templates/template-pages', () => ({
  NewTemplatePage: () => null,
  TemplatePage: () => null
}))
vi.mock('@/features/container-workspaces/templates/templates-page', () => ({ TemplatesPage: () => null }))
vi.mock('@/server/orchestrator/container-workspaces/reads', () => ({
  readWorkspaceTemplate: vi.fn(async () => ({})),
  readContainerWorkspaceCatalog: vi.fn(),
  readContainerWorkspaces: vi.fn(),
  readWorkspaceTemplates: vi.fn()
}))
vi.mock('@/features/platform/pages/firewall/page-entry', () => ({ FirewallPageEntry: () => null }))
vi.mock('@/features/platform/pages/remote-desktop-settings/page-entry', () => ({
  RemoteDesktopSettingsPageEntry: () => null
}))
vi.mock('@/features/platform/pages/ocr/page-entry', () => ({ OcrPageEntry: () => null }))
vi.mock('@/features/settings/casting/pages/external-adb/page-entry', () => ({ ExternalAdbPageEntry: () => null }))
vi.mock('@/features/settings/casting/pages/casting/page-entry', () => ({ CastingPageEntry: () => null }))
vi.mock('@/features/settings/orchestrator/pages/platform-runtime/page-entry', () => ({ default: () => null }))
vi.mock('@/features/platform/pages/console-defaults/page-entry', () => ({ default: () => null }))
vi.mock('@/features/applications/pages/application-viewer/page-layout.server', () => ({
  ApplicationViewerRouteLayout: () => null
}))
vi.mock('@/features/applications/pages/display-viewer/page-entry', () => ({ DisplayViewerPageEntry: () => null }))
vi.mock('@/features/applications/pages/shared/application-page-data.server', () => ({
  getApplicationPageMetadata: vi.fn()
}))

const gatedFeature = (key: FeatureFlagState['key'], owner: FeatureFlagState['owner']): FeatureFlagState =>
  previewFeature(key, owner, key)

/** The next gate reads this manifest, not one a previous gate still shares. */
const serveManifest = (manifest: FeatureFlagManifest) => {
  clearFeatureManifest()
  vi.mocked(orchestratorSettingsClient.getFeatures).mockResolvedValueOnce(manifest)
}

describe('feature-gated routes', () => {
  it('blocks direct Devices routes when the feature is absent', async () => {
    serveManifest({ revision: 1, features: [] })
    // The layout streams its feature check behind a Suspense boundary; run the gate it renders.
    const gate = (ExternalDeviceLayout({ children: 'Device registration' }).props as { children: ReactElement })
      .children
    const renderGate = gate.type as (props: unknown) => Promise<ReactNode>
    await expect(renderGate(gate.props)).rejects.toThrow('not-found')
  })

  it.each([
    [
      'Managed device',
      // The layout shows its skeleton at once, and what stands inside asks for the feature.
      async () => {
        const { children: device } = ManagedDeviceLayout({
          children: 'Device',
          params: Promise.resolve({ slug: 'phone' })
        }).props
        return device.type(device.props)
      },
      ApplicationViewerRouteLayout
    ],
    ['Device viewer', () => DeviceViewerPage({ params: Promise.resolve({ id: 'phone' }) }), DisplayViewerPageEntry],
    ['Android defaults', AndroidDefaultsPage, PlatformRuntimePageEntry],
    ['Display sessions', CastingPage, CastingPageEntry],
    ['Viewer', ViewerDefaultsPage, ConsoleDefaultsPageEntry]
  ] as const)('only serves %s when Android is on', async (_name, page, entry) => {
    const android = { ...gatedFeature('feature.android', 'android-apps'), enabled: false, effective: false }
    serveManifest({ revision: 1, features: [android] })
    await expect(page()).rejects.toThrow('not-found')

    serveManifest({
      revision: 2,
      features: [{ ...android, enabled: true, effective: true }]
    })
    await expect(page()).resolves.toMatchObject({ type: entry })
  })

  it.each([
    ['Agents', HostsPage, HostsPageEntry],
    ['Zones', ZonesPage, ZonesPageEntry],
    ['Agent', () => HostLayout({ children: null, params: Promise.resolve({ hostId: 'lab-1' }) }), HostPageEntry]
  ] as const)('only serves %s while agents are on and something uses them', async (_name, page, entry) => {
    const agents = { ...gatedFeature('feature.agents', 'host-agents'), enabled: true, effective: true }
    const docker = { ...gatedFeature('feature.docker', 'docker'), enabled: true, effective: true }
    for (const features of [[agents], [docker]]) {
      serveManifest({ revision: 1, features })
      await expect(page()).rejects.toThrow('not-found')
    }
    serveManifest({ revision: 2, features: [agents, docker] })
    await expect(page()).resolves.toMatchObject({ type: entry })
  })

  it.each([
    ['External ADB', ExternalAdbPage, ExternalAdbPageEntry, 'feature.external-devices', 'android-apps', 'stop_active'],
    ['Firewall', FirewallPage, FirewallPageEntry, 'feature.firewall', 'network-policy', 'stop_active'],
    [
      'Remote desktop settings',
      RemoteDesktopSettingsPage,
      RemoteDesktopSettingsPageEntry,
      'feature.remote-desktops',
      'remote-desktops',
      'stop_active'
    ],
    ['OCR perception', OcrPage, OcrPageEntry, 'feature.ocr', 'automations', 'block_new'],
    [
      'Raw virtual machines',
      RawMachinesPage,
      RawMachinesPageEntry,
      'feature.virtual-machines',
      'virtual-machines',
      'block_new'
    ],
    [
      'Virtual machine networks',
      NetworksPage,
      NetworksPageEntry,
      'feature.virtual-machines',
      'virtual-machines',
      'block_new'
    ],
    [
      'Virtual machine storage pools',
      StoragePoolsPage,
      StoragePoolsPageEntry,
      'feature.virtual-machines',
      'virtual-machines',
      'block_new'
    ],
    [
      'Storage pool volumes',
      () => StoragePoolLayout({ children: null, params: Promise.resolve({ hostId: 'local', poolUuid: 'pool' }) }),
      VolumesPageEntry,
      'feature.virtual-machines',
      'virtual-machines',
      'block_new'
    ],
    [
      'Workspaces',
      WorkspaceTemplatesPage,
      TemplatesPage,
      'feature.container-workspaces',
      'container-workspaces',
      'stop_active'
    ],
    [
      'New workspace',
      NewWorkspaceTemplatePage,
      NewTemplatePage,
      'feature.container-workspaces',
      'container-workspaces',
      'stop_active'
    ],
    [
      'Workspace',
      () => WorkspaceTemplatePage({ params: Promise.resolve({ id: '3d5e1b7a-2c4f-4a6b-8d9e-0f1a2b3c4d01' }) }),
      TemplatePage,
      'feature.container-workspaces',
      'container-workspaces',
      'stop_active'
    ]
  ] as const)(
    'only serves %s to direct requests when its feature is enabled',
    async (name, page, entry, key, owner, disablePolicy) => {
      const feature: FeatureFlagState = {
        ...previewFeature(key, owner, name),
        enabled: false,
        effective: false,
        disablePolicy
      }
      serveManifest({ revision: 1, features: [feature] })
      await expect(page()).rejects.toThrow('not-found')

      serveManifest({
        revision: 2,
        features: [{ ...feature, enabled: true, effective: true, revision: 2 }]
      })
      await expect(page()).resolves.toMatchObject({ type: entry })
    }
  )
})
