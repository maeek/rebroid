import { describe, expect, it } from 'vitest'
import { emptyNetworkDraft, networkDraftProblems, type NetworkDraft } from './network-definition'

const valid: NetworkDraft = {
  ...emptyNetworkDraft,
  name: 'lab',
  address: '10.20.0.1',
  dhcpStart: '10.20.0.10',
  dhcpEnd: '10.20.0.50'
}
const none = new Set<string>()
const problemsOf = (patch: Partial<NetworkDraft>, taken = none) =>
  networkDraftProblems({ ...valid, ...patch }, taken).map(problem => `${problem.field}:${problem.reason}`)

describe('networkDraftProblems', () => {
  it('rejects unsafe names, long bridge names and a taken name', () => {
    expect(problemsOf({ name: "a'b" })).toEqual(['name:invalid'])
    expect(problemsOf({ bridge: 'a-very-long-bridge-name' })).toEqual(['bridge:invalid'])
    expect(problemsOf({}, new Set(['lab']))).toEqual(['name:taken'])
  })

  it('rejects a DHCP range that is half empty, reversed, outside the subnet or over the network address', () => {
    expect(problemsOf({ dhcpEnd: '' })).toEqual(['dhcp:invalid'])
    expect(problemsOf({ dhcpStart: '10.20.0.50', dhcpEnd: '10.20.0.10' })).toEqual(['dhcp:invalid'])
    expect(problemsOf({ dhcpStart: '10.20.1.10', dhcpEnd: '10.20.1.20' })).toEqual(['dhcp:outside'])
    expect(problemsOf({ dhcpStart: '10.20.0.1', dhcpEnd: '10.20.0.20' })).toEqual(['dhcp:outside'])
  })
})
