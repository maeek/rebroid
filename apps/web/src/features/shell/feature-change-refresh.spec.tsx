import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { FeatureChangeRefresh } from './feature-change-refresh'
import type { FeatureFlagKey, FeatureFlagManifest } from '@/shared/contracts/feature-flags'

const refresh = vi.hoisted(() => vi.fn())
const stream = vi.hoisted(() => ({ changed: () => {} }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))
vi.mock('@/shared/model/live/live-events-provider', () => ({
  useTopicChange: (_topic: string, onChange: () => void) => {
    stream.changed = onChange
  }
}))

const manifest = (...effective: FeatureFlagKey[]) =>
  ({ features: effective.map(key => ({ key, effective: true })) }) as FeatureFlagManifest

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

it('keeps what the lists showed when the stream connects, and drops it once a feature is turned off', () => {
  const client = new QueryClient()
  client.setQueryData(['seen', 'machines', ''], { machines: 9 })
  const page = (flags: FeatureFlagManifest | null) => (
    <QueryClientProvider client={client}>
      <FeatureFlagsProvider manifest={flags}>
        <FeatureChangeRefresh />
      </FeatureFlagsProvider>
    </QueryClientProvider>
  )
  const { rerender } = render(page(manifest('feature.docker', 'feature.external-devices')))
  act(() => {
    stream.changed()
    vi.advanceTimersByTime(2_000)
  })
  expect(refresh).toHaveBeenCalledOnce()
  rerender(page(manifest('feature.external-devices', 'feature.docker')))
  rerender(page(null))
  expect(client.getQueryData(['seen', 'machines', ''])).toBeDefined()
  rerender(page(manifest('feature.docker')))
  expect(client.getQueryData(['seen', 'machines', ''])).toBeUndefined()
})
