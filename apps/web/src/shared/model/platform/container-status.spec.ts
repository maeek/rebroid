import { describe, expect, it } from 'vitest'
import { readContainerStatus } from './container-status'

describe('readContainerStatus', () => {
  it.each([
    ['Up 3 hours (healthy)', { health: 'healthy', seconds: 10_800, exitCode: null }],
    ['Up About an hour (unhealthy)', { health: 'unhealthy', seconds: 3_600, exitCode: null }],
    ['Up Less than a second (health: starting)', { health: 'starting', seconds: 0, exitCode: null }],
    ['Up 2 weeks (Paused)', { health: null, seconds: 1_209_600, exitCode: null }],
    ['Exited (137) About a minute ago', { health: null, seconds: 60, exitCode: 137 }],
    ['Created', { health: null, seconds: null, exitCode: null }]
  ])('reads %s', (status, expected) => expect(readContainerStatus(status)).toEqual(expected))
})
