import { describe, expect, it, vi } from 'vitest'
import { getOrchestratorHealthSummaryAction } from '@/server/orchestrator/diagnostics/actions'
import { getRequiredServerOrchestratorUiSettings } from '@/server/orchestrator/get-server-ui-settings'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { loadOrchestratorServicePageData, loadPlatformServicesPageData } from './page-data.server'
import type { OrchestratorHealth } from '@/shared/contracts/diagnostics'

vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }))
vi.mock('@/server/orchestrator/config', () => ({ getOrchestratorBaseUrl: () => 'http://runtime' }))
vi.mock('@/server/orchestrator/diagnostics/actions', () => ({ getOrchestratorHealthSummaryAction: vi.fn() }))
vi.mock('@/server/orchestrator/get-server-ui-settings', () => ({ getRequiredServerOrchestratorUiSettings: vi.fn() }))

vi.mock('@/server/orchestrator/platform/service-containers', () => ({ readServiceContainers: vi.fn() }))

const health = (online: boolean, docker = false) =>
  ({ services: { orchestrator: { ok: online }, docker: { ok: docker } } }) as OrchestratorHealth

describe('Services page data availability', () => {
  it('does not expose editable defaults if settings fail after a healthy probe', async () => {
    vi.mocked(getOrchestratorHealthSummaryAction).mockResolvedValue(health(true))
    vi.mocked(getRequiredServerOrchestratorUiSettings).mockRejectedValue(
      new OrchestratorRequestError('offline', 503, 'settings-ref')
    )
    const result = await loadPlatformServicesPageData()
    expect(result.initialHealth).toBeNull()
    expect(result.requestId).toBe('settings-ref')
  })

  it('keeps infrastructure diagnostics independent from connection settings', async () => {
    vi.mocked(getOrchestratorHealthSummaryAction).mockResolvedValue(health(true))
    const result = await loadOrchestratorServicePageData()
    expect(result.initialHealth?.services.orchestrator.ok).toBe(true)
    expect(getRequiredServerOrchestratorUiSettings).not.toHaveBeenCalled()
  })
})
