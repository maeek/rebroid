import { describe, expect, it } from 'vitest'
import { agentHost, connectedState, localHost, sshHost } from './host-fixtures'
import { filterHosts, hostActionBlock, hostsFor } from './host-model'

describe('host filters and actions', () => {
  const noFilters = { kind: 'all', state: 'all' }
  const lab = agentHost('lab', connectedState)

  it('reconnects only SSH hosts that are enabled', () => {
    const ssh = sshHost('ssh', connectedState)
    const sshOff = sshHost('ssh-off', { state: 'disabled' })
    expect(hostActionBlock(sshOff, 'reconnect')).toBe('disabled')
    expect(hostsFor([localHost, lab, ssh, sshOff], 'reconnect')).toEqual([ssh])
    expect(filterHosts([localHost, lab, ssh], { ...noFilters, kind: 'ssh' })).toEqual([ssh])
  })
})
