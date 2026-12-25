import { expect, it, vi } from 'vitest'
import { loadOverviewAddDevice } from '@/features/platform/pages/platform-overview/creation-actions'
import { toShellUser } from '@/server/auth/shell-user'
import { enabledKinds, newMachineDestination } from '@/shared/model/machines/machine-kinds'
import AddDevicePage from './android/page'
import NewContainerWorkspacePage from './container/page'
import NewMachinePage from './page'
import NewRemoteDesktopPage from './remote/page'
import NewVirtualMachinePage from './vm/page'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'
import type { PermissionMap } from '@/shared/permissions/permissions'

const state = vi.hoisted(() => ({ permissions: {}, isPlatformAdmin: false, features: [] as string[] }))
vi.mock('next/navigation', () => ({
  redirect: (href: string) => {
    throw new Error(`redirect:${href}`)
  }
}))
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }))
vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: async () => state }))
vi.mock('@/server/orchestrator/features', () => ({
  loadFeatureFlags: async () => ({ features: state.features.map(key => ({ key, effective: true })) }),
  requireFeature: async (key: string) => {
    if (!state.features.includes(key)) throw new Error('not found')
  }
}))
vi.mock('@/server/orchestrator/virtual-machines/provisioning-reads', () => ({ readMachineTemplates: async () => [] }))
vi.mock('@/server/orchestrator/virtual-machines/connection-access', () => ({ loadConnectableMachines: async () => [] }))
vi.mock('@/server/orchestrator/container-workspaces/reads', () => ({
  readContainerWorkspaceCatalog: async () => ({}),
  readContainerWorkspaces: async () => ({}),
  readWorkspaceTemplates: async () => ({})
}))
vi.mock('@/features/container-workspaces/create/new-workspace-page', () => ({
  NewWorkspacePage: () => null,
  NewWorkspacePageFailure: () => null
}))
vi.mock('@/server/orchestrator/orchestrator-page-read', () => ({
  readOrchestratorPage: async (read: () => Promise<unknown>) => ({ ok: true, data: await read() })
}))
vi.mock('@/server/orchestrator/remote-desktops/reads', () => ({
  readRemoteDesktops: async () => ({ remoteDesktops: [], available: true })
}))
vi.mock('@/features/remote-desktops/create/new-remote-desktop-page', () => ({ NewRemoteDesktopPage: () => null }))
vi.mock('@/features/applications/pages/create-app/page-entry', () => ({ CreateAppPageEntry: () => null }))
vi.mock('@/features/virtual-machines/provisioning/template-gallery', () => ({ TemplateGallery: () => null }))
vi.mock('@/features/machines/add-device-chooser', () => ({ AddDeviceChooser: () => null }))

const android = 'feature.android'
const external = 'feature.external-devices'
const vm = 'feature.virtual-machines'
const container = 'feature.container-workspaces'
const remote = 'feature.remote-desktops'
const all: FeatureFlagKey[] = [android, external, vm, container, remote]
const devices: PermissionMap = { 'applications:create': true, 'devices:enroll-external': true }
const machines: PermissionMap = { 'virtual-machines:view': true, 'virtual-machines:create': true }
const containers: PermissionMap = { 'container-workspaces:view': true, 'container-workspaces:create': true }
const desktops: PermissionMap = { 'remote-desktops:view': true, 'remote-desktops:create': true }

const chooser = async () => {
  try {
    return (await NewMachinePage()).props.kinds
  } catch (error) {
    return (error as Error).message
  }
}
const opens = (page: Promise<unknown>) =>
  page.then(
    () => true,
    () => false
  )

it.each<[string, PermissionMap, boolean, FeatureFlagKey[], string[], string | null]>([
  ['nothing', {}, false, all, [], null],
  ['Android', { 'applications:create': true }, false, all, ['android'], '/machines/new/android'],
  ['Android while it is off', { 'applications:create': true }, false, [vm], [], null],
  ['external devices', { 'devices:enroll-external': true }, false, all, ['external'], '/machines?connect=external'],
  ['external devices while they are off', { 'devices:enroll-external': true }, false, [android, vm], [], null],
  ['devices', devices, false, all, ['android', 'external'], '/machines/new'],
  ['virtual machines', machines, false, all, ['virtual-machine'], '/machines/new/vm'],
  ['virtual machines while they are off', machines, false, [android, external], [], null],
  ['containers', containers, false, all, ['container-workspace'], '/machines/new/container'],
  ['containers while they are off', containers, false, [android, external, vm], [], null],
  ['containers without seeing them', { 'container-workspaces:create': true }, false, all, [], null],
  ['remote desktops', desktops, false, all, ['remote-desktop'], '/machines/new/remote'],
  ['remote desktops while they are off', desktops, false, [android, external, vm, container], [], null],
  ['remote desktops without seeing them', { 'remote-desktops:create': true }, false, all, [], null],
  [
    'everything',
    devices,
    true,
    all,
    ['android', 'virtual-machine', 'container-workspace', 'remote-desktop', 'external'],
    '/machines/new'
  ],
  ['everything while only virtual machines are on', devices, true, [vm], ['virtual-machine'], '/machines/new/vm']
])(
  'offers the same kinds in the shell, the chooser, Overview and the pages behind them to an account that may add %s',
  async (_, permissions, isPlatformAdmin, features, kinds, href) => {
    Object.assign(state, { permissions, isPlatformAdmin, features })
    const user = toShellUser({ effectivePermissions: permissions, isPlatformAdmin } as Parameters<
      typeof toShellUser
    >[0])
    const shell = enabledKinds(user.permittedKinds ?? [], feature => features.includes(feature))
    expect(shell).toEqual(kinds)
    expect(newMachineDestination(shell)).toBe(href)
    expect(await chooser()).toEqual(kinds.length > 1 ? kinds : `redirect:${href ?? '/machines'}`)
    expect(await opens(AddDevicePage({ searchParams: Promise.resolve({}) }))).toBe(kinds.includes('android'))
    expect(await opens(NewVirtualMachinePage())).toBe(kinds.includes('virtual-machine'))
    expect(await opens(NewContainerWorkspacePage())).toBe(kinds.includes('container-workspace'))
    expect(await opens(NewRemoteDesktopPage())).toBe(kinds.includes('remote-desktop'))
    expect(await loadOverviewAddDevice()).toEqual(href && { href, label: kinds.length === 1 ? kinds[0] : 'any' })
  }
)
