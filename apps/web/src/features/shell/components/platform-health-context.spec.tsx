import { renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { usePollingQuery } from '@/hooks/use-polling-query'
import { PlatformHealthProvider, usePlatformHealth } from './platform-health-context'
import type { OrchestratorHealth, ServiceHealth } from '@/shared/contracts/diagnostics'

const navigation = vi.hoisted(() => ({ pathname: '/machines' }))
vi.mock('next/navigation', () => ({
  usePathname: () => navigation.pathname
}))
vi.mock('@/hooks/use-polling-query', () => ({ usePollingQuery: vi.fn() }))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/shared/model/live/live-events-provider', () => ({ useStreamLive: vi.fn(() => false) }))

const healthy = { ok: true, status: 'healthy', message: 'Ready' } satisfies ServiceHealth
const summary: OrchestratorHealth = {
  ok: false,
  docker: true,
  runtime: false,
  display: true,
  firewall: false,
  ocr: true,
  services: {
    orchestrator: healthy,
    docker: healthy,
    runtime: { ok: false, status: 'unhealthy', message: 'Privileged apps unavailable' },
    display: healthy,
    firewall: { ok: false, status: 'offline', message: 'Firewall could not be reached' },
    ocr: healthy
  }
}

const mockPoll = (data?: OrchestratorHealth, error?: Error, mutate = vi.fn()) =>
  vi.mocked(usePollingQuery).mockImplementation(key => ({
    data: key === 'orchestrator:health' ? data : undefined,
    error: key === 'orchestrator:health' ? error : undefined,
    dataUpdatedAt: 0,
    isLoading: false,
    isValidating: false,
    replaceData: vi.fn(),
    mutate
  }))

describe('health of a navigation entry', () => {
  const statusOf = (id: string) =>
    renderHook(() => usePlatformHealth(), {
      wrapper: ({ children }) => <PlatformHealthProvider polling>{children}</PlatformHealthProvider>
    }).result.current(id)
  it('shows nothing for a key missing from the answer, but says when there is no answer', () => {
    mockPoll(summary)
    expect(statusOf('relay')).toBeUndefined()
    mockPoll()
    expect(statusOf('relay')).toMatchObject({ label: 'Checking' })
    mockPoll(summary, new Error('Unavailable'))
    expect(statusOf('relay')).toMatchObject({ label: 'Unknown' })
  })
})
