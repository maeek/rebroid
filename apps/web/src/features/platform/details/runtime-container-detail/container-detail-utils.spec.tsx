import { describe, expect, it } from 'vitest'
import {
  formatByteRate,
  formatContainerPorts,
  formatUptime,
  canRestartThroughDevice,
  getActionButtonLabel
} from './container-detail-utils'

describe('orchestrator container detail utilities', () => {
  it('formats published and unpublished ports', () => {
    expect(
      formatContainerPorts([
        { ip: null, publicPort: 8080, privatePort: 80, type: 'tcp' },
        { ip: null, publicPort: null, privatePort: 5555, type: 'tcp' }
      ])
    ).toBe('*:8080 → 80/tcp, 5555/tcp')
    expect(formatContainerPorts([])).toBe('none')
  })

  it('formats network rates and uptime', () => {
    expect(formatByteRate(2048)).toBe('2.00 KB/s')
    expect(formatUptime(0)).toBe('0s')
    expect(formatUptime(45_000)).toBe('45s')
    expect(formatUptime((2 * 3600 + 14 * 60 + 5) * 1000)).toBe('2h 14m')
    expect(formatUptime((3 * 86_400 + 4 * 3600) * 1000)).toBe('3d 4h')
    expect(formatUptime(45_000, 'minutes')).toBe('<1m')
    expect(formatUptime((5 * 60 + 12) * 1000, 'minutes')).toBe('5m')
    expect(formatUptime((2 * 3600 + 14 * 60 + 5) * 1000, 'minutes')).toBe('2h 14m')
  })

  it('labels remove actions with force state', () => {
    expect(getActionButtonLabel('stop', false)).toBe('Stop container')
    expect(getActionButtonLabel('restart', false)).toBe('Restart device')
    expect(getActionButtonLabel('remove', false)).toBe('Remove container')
    expect(getActionButtonLabel('remove', true)).toBe('Force remove container')
  })

  it('restarts only running device runtimes', () => {
    const runtime = { state: 'running', component: 'runtime', applicationId: 'device-id' }
    expect(canRestartThroughDevice(runtime)).toBe(true)
    expect(canRestartThroughDevice({ ...runtime, state: 'exited' })).toBe(false)
    expect(canRestartThroughDevice({ ...runtime, applicationId: null })).toBe(false)
    expect(canRestartThroughDevice({ ...runtime, component: 'display-sidecar' })).toBe(false)
  })
})
