import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { ActionResultError } from '@/shared/actions/action-result'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { defaultOrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import { useAppsListController } from './use-apps-list-controller'
import type { FeatureFlagManifest } from '@/shared/contracts/feature-flags'

const router = vi.hoisted(() => ({ refresh: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))
vi.mock('@/lib/http/bff', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/http/bff')>()),
  getBff: vi.fn()
}))
vi.mock('@/server/orchestrator/applications/actions/lifecycle/lifecycle-actions', () => ({}))

beforeEach(() => {
  vi.mocked(getBff).mockReset().mockRejectedValue(new Error('offline'))
  router.refresh.mockReset()
  vi.useFakeTimers()
})
afterEach(() => vi.useRealTimers())

const inventoryFilter = () => true
const yourApps: never[] = []

type PageData = { androidEnabled: boolean; orchestratorError?: string }

/** The layout's flags say the opposite of the page data, as in a tab opened before the feature changed. */
const renderController = (initialProps: PageData) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const layoutFlags = {
    revision: 1,
    features: [{ key: 'feature.android', effective: !initialProps.androidEnabled }]
  } as FeatureFlagManifest
  return renderHook(
    (page: PageData) =>
      useAppsListController({
        ...page,
        canStop: true,
        canDelete: true,
        currentOwnerUserId: 'owner',
        inventoryFilter,
        yourApps,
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
