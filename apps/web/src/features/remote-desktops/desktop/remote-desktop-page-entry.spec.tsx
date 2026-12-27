import { beforeEach, expect, it, vi } from 'vitest'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { requireFeature } from '@/server/orchestrator/features'
import { readRemoteDesktop, readRemoteDesktops } from '@/server/orchestrator/remote-desktops/reads'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { getVisibleOwnerDisplayNames } from '@/server/users/owner-display-names'
import { previewRemoteDesktop } from '../preview-data'
import { RemoteDesktopFrame } from './remote-desktop-frame'
import { RemoteDesktopPageFailure } from './remote-desktop-page'
import { RemoteDesktopFrameContent, remoteDesktopSectionPage } from './remote-desktop-page-entry'
import { RemoteDesktopSection } from './remote-desktop-section'

vi.mock('next/navigation', async original => ({
  ...(await original<typeof import('next/navigation')>()),
  notFound: () => {
    throw new Error('not found')
  }
}))
vi.mock('@/server/auth/authorization', () => ({ getCurrentUser: vi.fn() }))
vi.mock('@/server/observability/request-id', () => ({
  getRequestId: () => Promise.resolve('request-id'),
  normalizeRequestId: (id: string) => id
}))
vi.mock('@/server/orchestrator/diagnostics/client', () => ({ orchestratorDiagnosticsClient: {} }))
vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('@/server/orchestrator/features', () => ({ requireFeature: vi.fn() }))
vi.mock('@/server/orchestrator/remote-desktops/reads', () => ({
  readRemoteDesktop: vi.fn(),
  readRemoteDesktops: vi.fn()
}))
vi.mock('@/server/users/owner-display-names', () => ({
  getVisibleOwnerDisplayNames: vi.fn(),
  getOwnerDisplayName: (names: Map<string, string>, id: string) => names.get(id)
}))
vi.mock('./remote-desktop-frame', () => ({ RemoteDesktopFrame: () => null }))
vi.mock('./remote-desktop-loading', () => ({ RemoteDesktopLoading: () => null }))
vi.mock('./remote-desktop-page', () => ({ RemoteDesktopPageFailure: () => null }))
vi.mock('./remote-desktop-section', () => ({ RemoteDesktopSection: () => null }))

const account = (isPlatformAdmin: boolean, view = true) =>
  vi.mocked(getCurrentUserContext).mockResolvedValue({
    ownerUserId: 'anna',
    isPlatformAdmin,
    permissions: { 'remote-desktops:view': view }
  } as never)
const params = Promise.resolve({ id: previewRemoteDesktop.id })
const open = () => RemoteDesktopFrameContent({ params, children: null })
const unavailable = () => new OrchestratorRequestError('Unavailable.', 503, 'request')

beforeEach(() => {
  vi.resetAllMocks()
  account(true)
  vi.mocked(readRemoteDesktop).mockResolvedValue({ ...previewRemoteDesktop, ownerUserId: 'jan' })
  vi.mocked(readRemoteDesktops).mockResolvedValue({ remoteDesktops: [], available: false })
  vi.mocked(getVisibleOwnerDisplayNames).mockReturnValue(new Map([['jan', 'Jan']]))
})

it('names the owner to administrators only, and says whether the relay is there', async () => {
  expect(await open()).toMatchObject({ type: RemoteDesktopFrame, props: { owner: { name: 'Jan' }, available: false } })
  account(false)
  expect((await open()).props).toMatchObject({ owner: undefined, abilities: { view: true, open: false } })
})

it('does not exist while the feature is off, without access or without the entry', async () => {
  vi.mocked(requireFeature).mockRejectedValueOnce(new Error('not found'))
  await expect(open()).rejects.toThrow('not found')
  account(false, false)
  await expect(open()).rejects.toThrow('not found')
  expect(readRemoteDesktop).not.toHaveBeenCalled()

  account(true)
  vi.mocked(readRemoteDesktop).mockRejectedValue(new OrchestratorRequestError('Missing.', 404, 'request'))
  await expect(open()).rejects.toThrow('not found')
})

it('lets the screen say itself what is missing when the list could not be read', async () => {
  vi.mocked(readRemoteDesktops).mockRejectedValue(unavailable())
  expect(await open()).toMatchObject({ type: RemoteDesktopFrame, props: { available: true } })
  vi.mocked(readRemoteDesktop).mockRejectedValue(unavailable())
  expect(await open()).toMatchObject({ type: RemoteDesktopPageFailure })
})

it('has a files page over SSH and RDP, and only for an account that may open it', async () => {
  const files = () => remoteDesktopSectionPage('files')({ params })
  expect(await remoteDesktopSectionPage('overview')({ params })).toMatchObject({ props: { view: 'overview' } })
  vi.mocked(readRemoteDesktop).mockResolvedValue({ ...previewRemoteDesktop, protocol: 'vnc' })
  await expect(files()).rejects.toThrow('not found')

  for (const protocol of ['rdp', 'ssh'] as const) {
    vi.mocked(readRemoteDesktop).mockResolvedValue({ ...previewRemoteDesktop, protocol })
    expect(await files()).toMatchObject({ type: RemoteDesktopSection, props: { view: 'files' } })
  }
  account(false)
  await expect(files()).rejects.toThrow('not found')
})
