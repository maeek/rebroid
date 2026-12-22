import { describe, expect, it } from 'vitest'
import { dockerRuntimeHealth } from './service-health'
import type { OrchestratorHealth, ServiceHealth } from '@/shared/contracts/diagnostics'

const healthy = { ok: true, status: 'healthy', message: 'Docker API is reachable.' } satisfies ServiceHealth
const offline = { ok: false, status: 'offline', message: 'Docker API is unavailable.' } satisfies ServiceHealth
const notChecked = {
  ok: false,
  status: 'disabled',
  message: 'Not checked while Android is off.'
} satisfies ServiceHealth

const health = (docker: ServiceHealth, runtime: ServiceHealth): Pick<OrchestratorHealth, 'services'> => ({
  services: { orchestrator: healthy, docker, runtime, display: notChecked, firewall: healthy, ocr: healthy }
})

describe('Docker health with the runtime check', () => {
  it("keeps Docker healthy, in Docker's own words, while the runtime is not checked", () => {
    expect(dockerRuntimeHealth(health(healthy, notChecked))).toEqual(healthy)
  })

  it('is degraded when the runtime was checked and does not suit devices', () => {
    const runtime = { ok: false, status: 'unhealthy', message: 'Privileged apps unavailable' } as const
    expect(dockerRuntimeHealth(health(healthy, runtime))).toEqual({ ...runtime, status: 'degraded' })
  })

  it('reports Docker itself first, and the runtime when both are fine', () => {
    expect(dockerRuntimeHealth(health(offline, notChecked))).toBe(offline)
    expect(dockerRuntimeHealth(health(healthy, healthy)).message).toContain('supports privileged app containers')
  })
})
