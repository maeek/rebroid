import { describe, expect, it } from 'vitest'
import { emptyNetworkDraft, networkDraftInput, networkDraftProblems, type NetworkDraft } from './network-definition'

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
  it('accepts a complete draft and one without a DHCP range or bridge', () => {
    expect(problemsOf({})).toEqual([])
    expect(problemsOf({ dhcpStart: '', dhcpEnd: '', bridge: '' })).toEqual([])
  })

  it('asks for a name and an address', () => {
    expect(problemsOf({ name: ' ', address: '' })).toEqual(['name:required', 'address:required'])
  })

  it('rejects unsafe names, long bridge names and a taken name', () => {
    expect(problemsOf({ name: "a'b" })).toEqual(['name:invalid'])
    expect(problemsOf({ bridge: 'a-very-long-bridge-name' })).toEqual(['bridge:invalid'])
    expect(problemsOf({}, new Set(['lab']))).toEqual(['name:taken'])
  })

  it('rejects addresses and prefixes that do not make a subnet', () => {
    expect(problemsOf({ address: '10.20.0.256' })).toEqual(['address:invalid'])
    expect(problemsOf({ address: '10.20.0.0', dhcpStart: '', dhcpEnd: '' })).toEqual(['address:outside'])
    expect(problemsOf({ prefix: '31' })).toEqual(['prefix:invalid'])
    expect(problemsOf({ prefix: '' })).toEqual(['prefix:invalid'])
  })

  it('rejects a DHCP range that is half empty, reversed, outside the subnet or over the network address', () => {
    expect(problemsOf({ dhcpEnd: '' })).toEqual(['dhcp:invalid'])
    expect(problemsOf({ dhcpStart: '10.20.0.50', dhcpEnd: '10.20.0.10' })).toEqual(['dhcp:invalid'])
    expect(problemsOf({ dhcpStart: '10.20.1.10', dhcpEnd: '10.20.1.20' })).toEqual(['dhcp:outside'])
    expect(problemsOf({ dhcpStart: '10.20.0.1', dhcpEnd: '10.20.0.20' })).toEqual(['dhcp:outside'])
  })
})

describe('networkDraftInput', () => {
  it('trims the values and leaves out what is empty', () => {
    expect(networkDraftInput({ ...valid, name: ' lab ', bridge: '', dhcpStart: '', dhcpEnd: '' })).toEqual({
      name: 'lab',
      forward: 'nat',
      ipv4: { address: '10.20.0.1', prefix: 24 },
      autostart: true,
      start: true
    })
    expect(networkDraftInput({ ...valid, bridge: 'virbr9' })).toMatchObject({
      bridge: 'virbr9',
      ipv4: { dhcp: { start: '10.20.0.10', end: '10.20.0.50' } }
    })
  })
})
