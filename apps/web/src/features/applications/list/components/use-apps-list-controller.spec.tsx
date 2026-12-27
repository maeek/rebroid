import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import {
  requestApplicationDeletionAction,
  requestApplicationStartAction,
  requestApplicationStopAction,
  startApplicationsAction
} from '@/server/orchestrator/applications/actions/lifecycle/lifecycle-actions'
import { ActionResultError, actionError, actionOk } from '@/shared/actions/action-result'
import { toAppGalleryItem } from '@/shared/contracts/application-gallery'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { useStreamLive } from '@/shared/model/live/live-events-provider'
import { defaultOrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import { galleryPreviewApplications } from '../apps-gallery-preview-data'
import { useAppsListController } from './use-apps-list-controller'
import type { AppGalleryItem } from '@/shared/contracts/application-gallery'
import type { FeatureFlagManifest } from '@/shared/contracts/feature-flags'

const router = vi.hoisted(() => ({ refresh: vi.fn() }))
vi.mock('next/navigation', async original => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => router
}))
vi.mock('@/lib/http/bff', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/http/bff')>()),
  getBff: vi.fn()
}))
vi.mock('@/server/orchestrator/applications/actions/lifecycle/lifecycle-actions', () => ({
  requestApplicationStartAction: vi.fn(),
  requestApplicationStopAction: vi.fn(),
  requestApplicationDeletionAction: vi.fn(),
  startApplicationsAction: vi.fn(),
  stopApplicationsAction: vi.fn(),
  deleteApplicationsAction: vi.fn()
}))
vi.mock('@/shared/model/live/live-events-provider', () => ({ useStreamLive: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))

beforeEach(() => {
  vi.mocked(getBff).mockReset().mockRejectedValue(new Error('offline'))
  vi.mocked(useStreamLive).mockReturnValue(false)
  router.refresh.mockReset()
  vi.mocked(startApplicationsAction).mockReset()
  vi.useFakeTimers({ now: pageLoadedAt })
})
afterEach(() => vi.useRealTimers())

const inventoryFilter = () => true
const pageLoadedAt = Date.parse('2026-12-22T10:00:00Z')
const noApps: AppGalleryItem[] = []
const selection = { active: true, ids: new Set(['Alpha', 'Beta']), toggle: vi.fn(), start: vi.fn(), end: vi.fn() }

type PageData = { androidEnabled: boolean; orchestratorError?: string }

/** The layout's flags say the opposite of the page data, as in a tab opened before the feature changed. */
const renderController = (initialProps: PageData, yourApps = noApps) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const layoutFlags = {
    revision: 1,
    features: [{ key: 'feature.android', effective: !initialProps.androidEnabled }]
  } as FeatureFlagManifest
  const view = renderHook(
    (page: PageData) =>
      useAppsListController({
        ...page,
        canStart: true,
        canStop: true,
        canDelete: true,
        currentOwnerUserId: 'owner',
        inventoryFilter,
        selection,
        yourApps,
        appsLoadedAt: yourApps.length ? pageLoadedAt : undefined,
        initialSettings: defaultOrchestratorUiSettings
      }),
    {
      initialProps,
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>
          <FeatureFlagsProvider manifest={layoutFlags}>{children}</FeatureFlagsProvider>
        </QueryClientProvider>
      )
    }
  )
  return { ...view, client }
}
const tenMinutes = () => act(() => vi.advanceTimersByTimeAsync(10 * 60_000))

it('never asks for devices while the page says Android is off', async () => {
  const { result } = renderController({ androidEnabled: false })
  await tenMinutes()
  expect(getBff).not.toHaveBeenCalled()
  expect(result.current.managedUnavailable).toBe(false)
})

it('reports a failed list while the page says Android is on, and stops asking and reporting once it goes off', async () => {
  const { result, rerender } = renderController({ androidEnabled: true })
  await tenMinutes()
  expect(result.current.managedUnavailable).toBe(true)
  const reads = vi.mocked(getBff).mock.calls.length
  expect(reads).toBeGreaterThan(1)
  rerender({ androidEnabled: false })
  await tenMinutes()
  expect(getBff).toHaveBeenCalledTimes(reads)
  expect(result.current.managedUnavailable).toBe(false)
})

it('reports devices that cannot be listed because Android lost its support, without asking for them', async () => {
  const { result } = renderController({ androidEnabled: false, orchestratorError: 'Unavailable' })
  await tenMinutes()
  expect(getBff).not.toHaveBeenCalled()
  expect(result.current.managedUnavailable).toBe(true)
})

it.each([
  ['conflict', 1],
  ['unavailable', 0]
] as const)(
  'reads the page again only when the list is refused because Android went off: %s',
  async (code, refreshes) => {
    vi.mocked(getBff).mockRejectedValue(new ActionResultError({ code, message: 'Refused' } as never))
    const { rerender } = renderController({ androidEnabled: true })
    router.refresh.mockImplementation(() => rerender({ androidEnabled: false }))
    await tenMinutes()
    expect(router.refresh).toHaveBeenCalledTimes(refreshes)
  }
)

const device = (id: string, status: 'running' | 'stopped'): AppGalleryItem => ({
  ...toAppGalleryItem(galleryPreviewApplications[0]),
  id,
  name: id,
  ownerUserId: 'owner',
  status,
  running: status === 'running',
  lifecycleStage: status === 'running' ? 'ready' : 'stopped',
  updatedAt: new Date(pageLoadedAt - 60_000)
})
/** The list as the server answers it once someone else has changed the devices. */
const answerChanged = (apps: AppGalleryItem[]) =>
  vi
    .mocked(getBff)
    .mockImplementation(() =>
      Promise.resolve(apps.map(app => ({ ...app, updatedAt: new Date(pageLoadedAt).toISOString() })))
    )
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const settle = () => wait(0)
/** The page with the read it does on opening out of the way. */
const openList = async (apps: AppGalleryItem[]) => {
  vi.mocked(getBff).mockResolvedValueOnce(apps)
  const view = renderController({ androidEnabled: true }, apps)
  await settle()
  vi.mocked(getBff).mockClear()
  return view
}
const refused = actionError({ message: 'Refused.', code: 'conflict' })
const accepted = actionOk({ status: 'provisioning' as const, lifecycleStage: 'queued' as const, message: null })

it.each([
  ['some devices fail', actionOk([accepted, refused]), ['Alpha']],
  ['every device fails', actionOk([refused, refused]), []],
  ['the request fails', refused, []]
])('reads the list again after a bulk action when %s', async (_, answer, worked) => {
  vi.mocked(startApplicationsAction).mockResolvedValue(answer)
  const { result } = await openList([device('Alpha', 'stopped'), device('Beta', 'stopped')])
  answerChanged([device('Alpha', 'running'), device('Beta', 'running')])
  let started: Promise<ReadonlySet<string>> | undefined
  act(() => {
    started = result.current.selectionPart?.actions.start?.run()
  })
  expect(result.current.allApps.map(app => app.status)).toEqual(['provisioning', 'provisioning'])
  expect(getBff).not.toHaveBeenCalled()
  await settle()
  expect([...((await started) ?? [])]).toEqual(worked)
  expect(startApplicationsAction).toHaveBeenCalledExactlyOnceWith(['Alpha', 'Beta'])
  expect(getBff).toHaveBeenCalledOnce()
  expect(result.current.allApps.map(app => app.status)).toEqual(['running', 'running'])
  expect(router.refresh).not.toHaveBeenCalled()
})

it('reads the list again after a failed start, stop or deletion of one device', async () => {
  vi.mocked(requestApplicationStartAction).mockResolvedValue(refused)
  vi.mocked(requestApplicationStopAction).mockResolvedValue(refused)
  vi.mocked(requestApplicationDeletionAction).mockResolvedValue(refused)
  const app = device('Alpha', 'stopped')
  const { result } = await openList([app])
  answerChanged([device('Alpha', 'running')])
  const context = () => result.current.contextValue
  for (const [index, action] of (['start', 'stop', 'delete'] as const).entries()) {
    // The second and third answers equal the first, and still replace the older state that the failure puts back.
    if (action === 'start') await act(() => context().startApp(app))
    else {
      act(() => context().openPendingAppAction({ action, device: app }))
      await act(() => context().confirmPendingAppAction())
    }
    await settle()
    expect(getBff).toHaveBeenCalledTimes(index + 1)
    expect(result.current.allApps[0].status).toBe('running')
    await act(() => vi.advanceTimersByTimeAsync(1))
  }
})

it('shows on opening what changed since the server rendered the page', async () => {
  answerChanged([device('Alpha', 'running')])
  const { result } = renderController({ androidEnabled: true }, [device('Alpha', 'stopped')])
  expect(result.current.allApps[0].status).toBe('stopped')
  await settle()
  expect(result.current.allApps[0].status).toBe('running')
})

it('follows announced changes, and reads at the interval of the setting only without them', async () => {
  const apps = [device('Alpha', 'stopped')]
  vi.mocked(useStreamLive).mockReturnValue(true)
  const live = await openList(apps)
  expect(live.client.getQueryCache().getAll()[0].meta).toEqual({ topics: ['devices'] })
  vi.mocked(getBff).mockResolvedValue(apps)
  await wait(59_999)
  expect(getBff).not.toHaveBeenCalled()
  await wait(1)
  expect(getBff).toHaveBeenCalledOnce()
  live.unmount()

  vi.mocked(useStreamLive).mockReturnValue(false)
  await openList(apps)
  await wait(defaultOrchestratorUiSettings.appListRefreshIntervalSeconds * 1000)
  expect(getBff).toHaveBeenCalledOnce()
})

it('does not keep an accepted stop on screen when the device had already stopped', async () => {
  const app = device('Alpha', 'running')
  vi.mocked(useStreamLive).mockReturnValue(true)
  const { result } = await openList([app])
  answerChanged([device('Alpha', 'stopped')])
  vi.mocked(requestApplicationStopAction).mockResolvedValue(
    actionOk({ status: 'stopped' as const, lifecycleStage: 'stopping' as const, message: null })
  )
  act(() => result.current.contextValue.openPendingAppAction({ action: 'stop', device: app }))
  await act(() => result.current.contextValue.confirmPendingAppAction())
  await settle()
  expect(getBff).toHaveBeenCalledOnce()
  expect(result.current.allApps[0].lifecycleStage).toBe('stopped')
})
