import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { getBff } from '@/lib/http/bff'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { defaultOrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import { useAppsListController } from './use-apps-list-controller'
import type { FeatureFlagManifest } from '@/shared/contracts/feature-flags'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock('@/lib/http/bff', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/http/bff')>()),
  getBff: vi.fn()
}))
vi.mock('@/server/orchestrator/applications/actions/lifecycle/lifecycle-actions', () => ({}))

afterEach(() => vi.useRealTimers())

const inventoryFilter = () => true
const yourApps: never[] = []

const renderController = (androidOn: boolean) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const flags = { android: androidOn }
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <FeatureFlagsProvider
        manifest={
          { revision: 1, features: [{ key: 'feature.android', effective: flags.android }] } as FeatureFlagManifest
        }
      >
        {children}
      </FeatureFlagsProvider>
    </QueryClientProvider>
  )
  const view = renderHook(
    () =>
      useAppsListController({
        canStop: true,
        canDelete: true,
        currentOwnerUserId: 'owner',
        inventoryFilter,
        yourApps,
        initialSettings: defaultOrchestratorUiSettings
      }),
    { wrapper }
  )
  return {
    ...view,
    turnOff: () => {
      flags.android = false
      view.rerender()
    }
  }
}
const deviceReads = () => vi.mocked(getBff).mock.calls.filter(([path]) => path === '/api/bff/devices').length

it('never asks for devices while Android is off', async () => {
  vi.useFakeTimers()
  const { result } = renderController(false)
  await act(() => vi.advanceTimersByTimeAsync(10 * 60_000))
  expect(deviceReads()).toBe(0)
  expect(result.current.managedUnavailable).toBe(false)
})

it('reports a failed list while Android is on, and stops asking and reporting once it goes off', async () => {
  vi.mocked(getBff).mockRejectedValue(new Error('offline'))
  vi.useFakeTimers()
  const { result, turnOff } = renderController(true)
  await act(() => vi.advanceTimersByTimeAsync(10 * 60_000))
  expect(result.current.managedUnavailable).toBe(true)
  const reads = deviceReads()
  expect(reads).toBeGreaterThan(1)
  turnOff()
  await act(() => vi.advanceTimersByTimeAsync(10 * 60_000))
  expect(deviceReads()).toBe(reads)
  expect(result.current.managedUnavailable).toBe(false)
})
