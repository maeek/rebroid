import { createTranslator } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
import {
  canRestartThroughDevice,
  containerChanges,
  formatContainerPort,
  getActionButtonLabel,
  summarizePorts
} from './container-detail-utils'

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

  it('names each port once, and an address only where a port is not open on all of them', () => {
    const port = { publicPort: 8080, privatePort: 80, type: 'tcp' }
    expect(
      summarizePorts([
        { ...port, ip: '0.0.0.0' },
        { ...port, ip: '::' },
        { ...port, ip: '127.0.0.1', publicPort: 9000, privatePort: 9000 },
        { ...port, ip: '::1', publicPort: 9000, privatePort: 9000 },
        { ip: null, publicPort: null, privatePort: 443, type: 'tcp' }
      ])
    ).toEqual({
      published: ['8080 → 80/tcp', '127.0.0.1:9000 → 9000/tcp', '[::1]:9000 → 9000/tcp'],
      exposed: ['443/tcp']
    })
  })

  it('labels remove actions with force state', () => {
    expect(t(getActionButtonLabel('stop', false))).toBe('Stop container')
    expect(t(getActionButtonLabel('restart', false))).toBe('Restart container')
    expect(t(getActionButtonLabel('restartDevice', false))).toBe('Restart device')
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

  it('offers every change on a container that Docker alone looks after, as its state allows', () => {
    const web = { state: 'running', component: null, applicationId: null, managed: false, labels: {} }
    expect(containerChanges(web)).toEqual({
      start: false,
      stop: true,
      remove: true,
      restart: 'restart',
      pause: true,
      unpause: false,
      kill: true,
      update: true,
      rename: true,
      edit: true,
      duplicate: true
    })
    expect(containerChanges({ ...web, state: 'paused' })).toMatchObject({
      restart: null,
      pause: false,
      unpause: true,
      edit: false,
      duplicate: true
    })
    expect(containerChanges({ ...web, state: 'exited' })).toMatchObject({ restart: null, kill: false, rename: true })
  })

  it('starts only what was created or has ended, and leaves machines to their own page', () => {
    const web = { state: 'exited', component: null, applicationId: null, managed: false, labels: {} }
    const starts = (changes: object) => containerChanges({ ...web, ...changes }).start
    expect([starts({}), starts({ state: 'created' }), starts({ ownService: true })]).toEqual([true, true, true])
    for (const changes of [{ state: 'running' }, { state: 'dead' }, { applicationId: 'app-1', managed: true }])
      expect(starts(changes)).toBe(false)
  })

  it('stops and removes what a machine or a helper left behind, but no workspace that exists', () => {
    const labels = { 'com.rebroid.kind': 'container-workspace' }
    const workspace = { state: 'running', component: null, applicationId: 'w-1', managed: true, labels }
    expect(containerChanges(workspace)).toMatchObject({ stop: false, remove: false })
    for (const left of [
      { ...workspace, orphaned: true },
      { ...workspace, applicationId: null, labels: {}, ownService: true }
    ])
      expect(containerChanges(left)).toMatchObject({ stop: true, remove: true })
  })

  it('changes nothing about Rebroid’s own services', () => {
    const service = {
      state: 'running',
      component: null,
      applicationId: null,
      managed: false,
      labels: {},
      ownService: true
    }
    const nothing = {
      start: false,
      stop: false,
      remove: false,
      restart: null,
      pause: false,
      unpause: false,
      kill: false,
      update: false,
      rename: false,
      edit: false,
      duplicate: false
    }
    expect(containerChanges(service)).toEqual(nothing)
    expect(containerChanges({ ...service, state: 'paused' })).toEqual(nothing)
  })

  it('updates a container that is settled and not known to be current', () => {
    const web = { state: 'running', component: null, applicationId: null, managed: false, labels: {} }
    const offers = (changes: object) => containerChanges({ ...web, ...changes }).update
    expect([offers({ update: 'available' }), offers({ update: null }), offers({ state: 'exited' })]).toEqual([
      true,
      true,
      true
    ])
    for (const changes of [{ update: 'current' }, { state: 'paused' }, { state: 'restarting' }, { ownService: true }])
      expect(offers(changes)).toBe(false)
  })

  it('leaves the containers of machines to their own lifecycle', () => {
    const device = { state: 'running', component: 'runtime', applicationId: 'device-id', managed: true, labels: {} }
    const refused = {
      start: false,
      stop: true,
      remove: true,
      pause: false,
      unpause: false,
      kill: false,
      update: false,
      rename: false,
      edit: false,
      duplicate: false
    }
    expect(containerChanges(device)).toEqual({ restart: 'restartDevice', ...refused })
    expect(containerChanges({ ...device, component: 'display-sidecar' })).toEqual({ restart: null, ...refused })
  })
})
