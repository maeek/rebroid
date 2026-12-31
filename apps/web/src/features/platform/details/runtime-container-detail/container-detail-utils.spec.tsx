import { describe, expect, it } from 'vitest'
import { containerChanges, summarizePorts } from './container-detail-utils'

describe('orchestrator container detail utilities', () => {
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
