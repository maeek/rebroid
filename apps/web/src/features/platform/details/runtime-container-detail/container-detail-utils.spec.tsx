import { createTranslator } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
import { canRestartThroughDevice, formatContainerPort, getActionButtonLabel } from './container-detail-utils'

const t = createTranslator({
  locale: 'en',
  messages: loadMessages('en'),
  namespace: 'platformDetails.container.actions'
})

describe('orchestrator container detail utilities', () => {
  it('formats published and unpublished ports', () => {
    expect(formatContainerPort({ ip: null, publicPort: 8080, privatePort: 80, type: 'tcp' })).toBe('*:8080 → 80/tcp')
    expect(formatContainerPort({ ip: null, publicPort: null, privatePort: 5555, type: 'tcp' })).toBe('5555/tcp')
  })

  it('labels remove actions with force state', () => {
    expect(t(getActionButtonLabel('stop', false))).toBe('Stop container')
    expect(t(getActionButtonLabel('restart', false))).toBe('Restart device')
    expect(t(getActionButtonLabel('remove', false))).toBe('Remove container')
    expect(t(getActionButtonLabel('remove', true))).toBe('Force remove container')
  })

  it('restarts only running device runtimes', () => {
    const runtime = { state: 'running', component: 'runtime', applicationId: 'device-id', labels: {} }
    expect(canRestartThroughDevice(runtime)).toBe(true)
    expect(canRestartThroughDevice({ ...runtime, state: 'exited' })).toBe(false)
    expect(canRestartThroughDevice({ ...runtime, applicationId: null })).toBe(false)
    expect(canRestartThroughDevice({ ...runtime, component: 'display-sidecar' })).toBe(false)
    const labels = { 'com.rebroid.kind': 'container-workspace' }
    expect(canRestartThroughDevice({ ...runtime, labels })).toBe(false)
  })
})
