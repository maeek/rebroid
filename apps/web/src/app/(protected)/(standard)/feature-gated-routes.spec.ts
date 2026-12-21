import type { ReactElement, ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import ManagedDeviceLayout from '@/app/(protected)/(standard)/machines/android/[slug]/layout'
import ExternalDeviceLayout from '@/app/(protected)/(standard)/machines/external/layout'
import VirtualMachinePage from '@/app/(protected)/(standard)/machines/vm/[hostId]/[uuid]/page'
import CastingPage from '@/app/(protected)/(standard)/platform/casting/page'
import ViewerDefaultsPage from '@/app/(protected)/(standard)/platform/console/page'
import ExternalAdbPage from '@/app/(protected)/(standard)/platform/external-adb/page'
import OcrPage from '@/app/(protected)/(standard)/platform/ocr/page'
import AndroidDefaultsPage from '@/app/(protected)/(standard)/platform/runtime/page'
import RuntimeLayout from '@/app/(protected)/(standard)/runtime/layout'
import FirewallPage from '@/app/(protected)/(standard)/security/firewall/page'
import HostPage from '@/app/(protected)/(standard)/virtual-machines/hosts/[hostId]/page'
import HostsPage from '@/app/(protected)/(standard)/virtual-machines/hosts/page'
import RawMachinePage from '@/app/(protected)/(standard)/virtual-machines/machines/[hostId]/[uuid]/page'
import RawMachinesPage from '@/app/(protected)/(standard)/virtual-machines/machines/page'
import NetworksPage from '@/app/(protected)/(standard)/virtual-machines/networks/page'
import StoragePoolVolumesPage from '@/app/(protected)/(standard)/virtual-machines/storage-pools/[hostId]/[poolUuid]/page'
import StoragePoolsPage from '@/app/(protected)/(standard)/virtual-machines/storage-pools/page'
import DeviceViewerPage from '@/app/(protected)/viewer/devices/[id]/page'
import VmViewerPage from '@/app/(protected)/viewer/vm/[hostId]/[uuid]/page'
import { ApplicationViewerRouteLayout } from '@/features/applications/pages/application-viewer/page-layout.server'
import { DisplayViewerPageEntry } from '@/features/applications/pages/display-viewer/page-entry'
import ConsoleDefaultsPageEntry from '@/features/platform/pages/console-defaults/page-entry'
import { FirewallPageEntry } from '@/features/platform/pages/firewall/page-entry'
import { OcrPageEntry } from '@/features/platform/pages/ocr/page-entry'
import { CastingPageEntry } from '@/features/settings/casting/pages/casting/page-entry'
import { ExternalAdbPageEntry } from '@/features/settings/casting/pages/external-adb/page-entry'
import PlatformRuntimePageEntry from '@/features/settings/orchestrator/pages/platform-runtime/page-entry'
import { NetworksPageEntry } from '@/features/virtual-machines/admin/networks-page-entry'
import { RawMachinePageEntry } from '@/features/virtual-machines/admin/raw-machine-page-entry'
import { RawMachinesPageEntry } from '@/features/virtual-machines/admin/raw-machines-page-entry'
import { StoragePoolsPageEntry } from '@/features/virtual-machines/admin/storage-pools-page-entry'
import { VolumesPageEntry } from '@/features/virtual-machines/admin/volumes-page-entry'
import { HostPageEntry } from '@/features/virtual-machines/hosts/host-page-entry'
import { HostsPageEntry } from '@/features/virtual-machines/hosts/hosts-page-entry'
import { VirtualMachinePageEntry } from '@/features/virtual-machines/machine/machine-page-entry'
import { getCurrentUser } from '@/server/auth/authorization'
import { orchestratorSettingsClient } from '@/server/orchestrator/settings/client'
import type { FeatureFlagState } from '@/shared/contracts/feature-flags'

vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('not-found')
  })
}))
vi.mock('@/server/orchestrator/settings/client', () => ({ orchestratorSettingsClient: { getFeatures: vi.fn() } }))
vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: vi.fn(), requireAdmin: vi.fn() }))
vi.mock('next/server', () => ({ connection: vi.fn() }))
vi.mock('@/features/virtual-machines/machine/machine-page-entry', () => ({ VirtualMachinePageEntry: () => null }))
vi.mock('@/features/virtual-machines/hosts/hosts-page-entry', () => ({ HostsPageEntry: () => null }))
vi.mock('@/features/virtual-machines/hosts/host-page-entry', () => ({ HostPageEntry: () => null }))
vi.mock('@/features/virtual-machines/admin/raw-machine-page-entry', () => ({ RawMachinePageEntry: () => null }))
vi.mock('@/features/virtual-machines/admin/raw-machines-page-entry', () => ({ RawMachinesPageEntry: () => null }))
vi.mock('@/features/virtual-machines/admin/networks-page-entry', () => ({ NetworksPageEntry: () => null }))
vi.mock('@/features/virtual-machines/admin/storage-pools-page-entry', () => ({ StoragePoolsPageEntry: () => null }))
vi.mock('@/features/virtual-machines/admin/volumes-page-entry', () => ({ VolumesPageEntry: () => null }))
vi.mock('@/features/platform/pages/firewall/page-entry', () => ({ FirewallPageEntry: () => null }))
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

const gatedFeature = (key: FeatureFlagState['key'], owner: FeatureFlagState['owner']): FeatureFlagState => ({
  key,
  owner,
  description: key,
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
  revision: 1,
  dependencies: [],
  conflicts: []
})

describe('feature-gated routes', () => {
  it('blocks direct Devices routes when the feature is absent', async () => {
    vi.mocked(orchestratorSettingsClient.getFeatures).mockResolvedValueOnce({ revision: 1, features: [] })
    // The layout streams its feature check behind a Suspense boundary; run the gate it renders.
    const gate = (ExternalDeviceLayout({ children: 'Device registration' }).props as { children: ReactElement })
      .children
    const renderGate = gate.type as (props: unknown) => Promise<ReactNode>
    await expect(renderGate(gate.props)).rejects.toThrow('not-found')
  })

  it('only serves the Docker pages when Docker is on', async () => {
    const docker = { ...gatedFeature('feature.docker', 'docker'), enabled: false, effective: false }
    vi.mocked(orchestratorSettingsClient.getFeatures).mockResolvedValueOnce({ revision: 1, features: [docker] })
    await expect(RuntimeLayout({ children: 'Containers' })).rejects.toThrow('not-found')

    vi.mocked(orchestratorSettingsClient.getFeatures).mockResolvedValueOnce({
      revision: 2,
      features: [{ ...docker, enabled: true, effective: true }]
    })
    await expect(RuntimeLayout({ children: 'Containers' })).resolves.toBe('Containers')
  })

  it.each([
    [
      'Managed device',
      () => ManagedDeviceLayout({ children: 'Device', params: Promise.resolve({ slug: 'phone' }) }),
      ApplicationViewerRouteLayout
    ],
    ['Device viewer', () => DeviceViewerPage({ params: Promise.resolve({ id: 'phone' }) }), DisplayViewerPageEntry],
    ['Android defaults', AndroidDefaultsPage, PlatformRuntimePageEntry],
    ['Display sessions', CastingPage, CastingPageEntry],
    ['Viewer defaults', ViewerDefaultsPage, ConsoleDefaultsPageEntry]
  ] as const)('only serves %s when Android is on', async (_name, page, entry) => {
    const android = { ...gatedFeature('feature.android', 'android-apps'), enabled: false, effective: false }
    vi.mocked(orchestratorSettingsClient.getFeatures).mockResolvedValueOnce({ revision: 1, features: [android] })
    await expect(page()).rejects.toThrow('not-found')

    vi.mocked(orchestratorSettingsClient.getFeatures).mockResolvedValueOnce({
      revision: 2,
      features: [{ ...android, enabled: true, effective: true }]
    })
    await expect(page()).resolves.toMatchObject({ type: entry })
  })

  it.each([
    ['External ADB', ExternalAdbPage, ExternalAdbPageEntry, 'feature.external-devices', 'android-apps', 'stop_active'],
    ['Firewall', FirewallPage, FirewallPageEntry, 'feature.firewall', 'network-policy', 'block_new'],
    ['OCR perception', OcrPage, OcrPageEntry, 'feature.ocr', 'automations', 'block_new'],
    [
      'Virtual machine page',
      () =>
        VirtualMachinePage({
          params: Promise.resolve({ hostId: 'local', uuid: '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01' }),
          searchParams: Promise.resolve({})
        }),
      VirtualMachinePageEntry,
      'feature.virtual-machines',
      'virtual-machines',
      'block_new'
    ],
    ['Virtual machine hosts', HostsPage, HostsPageEntry, 'feature.virtual-machines', 'virtual-machines', 'block_new'],
    [
      'Virtual machine host',
      () => HostPage({ params: Promise.resolve({ hostId: 'lab-1' }) }),
      HostPageEntry,
      'feature.virtual-machines',
      'virtual-machines',
      'block_new'
    ],
    [
      'Raw virtual machines',
      () => RawMachinesPage({ searchParams: Promise.resolve({}) }),
      RawMachinesPageEntry,
      'feature.virtual-machines',
      'virtual-machines',
      'block_new'
    ],
    [
      'Raw virtual machine',
      () =>
        RawMachinePage({
          params: Promise.resolve({ hostId: 'local', uuid: '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01' }),
          searchParams: Promise.resolve({})
        }),
      RawMachinePageEntry,
      'feature.virtual-machines',
      'virtual-machines',
      'block_new'
    ],
    [
      'Virtual machine networks',
      () => NetworksPage({ searchParams: Promise.resolve({}) }),
      NetworksPageEntry,
      'feature.virtual-machines',
      'virtual-machines',
      'block_new'
    ],
    [
      'Virtual machine storage pools',
      () => StoragePoolsPage({ searchParams: Promise.resolve({ host: 'lab-1' }) }),
      StoragePoolsPageEntry,
      'feature.virtual-machines',
      'virtual-machines',
      'block_new'
    ],
    [
      'Storage pool volumes',
      () => StoragePoolVolumesPage({ params: Promise.resolve({ hostId: 'local', poolUuid: 'pool' }) }),
      VolumesPageEntry,
      'feature.virtual-machines',
      'virtual-machines',
      'block_new'
    ]
  ] as const)(
    'only serves %s to direct requests when its feature is enabled',
    async (name, page, entry, key, owner, disablePolicy) => {
      const feature: FeatureFlagState = {
        key,
        owner,
        description: name,
        control: 'runtime',
        mutable: true,
        enabled: false,
        supported: true,
        support: { status: 'available', message: '' },
        effective: false,
        syncStatus: 'applied',
        syncErrorCode: null,
        disablePolicy,
        lifecycle: 'permanent',
        removalCondition: null,
        revision: 1,
        dependencies: [],
        conflicts: []
      }
      vi.mocked(orchestratorSettingsClient.getFeatures).mockResolvedValueOnce({ revision: 1, features: [feature] })
      await expect(page()).rejects.toThrow('not-found')

      vi.mocked(orchestratorSettingsClient.getFeatures).mockResolvedValueOnce({
        revision: 2,
        features: [{ ...feature, enabled: true, effective: true, revision: 2 }]
      })
      await expect(page()).resolves.toMatchObject({ type: entry })
    }
  )

  it('blocks the full-page virtual machine console when the feature is absent', async () => {
    vi.mocked(getCurrentUser).mockResolvedValueOnce({ effectivePermissions: [], isPlatformAdmin: true } as never)
    vi.mocked(orchestratorSettingsClient.getFeatures).mockResolvedValueOnce({ revision: 1, features: [] })
    await expect(
      VmViewerPage({ params: Promise.resolve({ hostId: 'local', uuid: '6f2c5d1a-3b8e-4c47-9a10-5e2d7f8b9c01' }) })
    ).rejects.toThrow('not-found')
  })
})
