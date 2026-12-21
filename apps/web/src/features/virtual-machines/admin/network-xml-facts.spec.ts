import { describe, expect, it } from 'vitest'
import { networkXmlFacts } from './network-xml-facts'

const xml = `<network>
  <name>default</name>
  <forward mode='nat'>
    <nat>
      <port start='1024' end='65535'/>
    </nat>
  </forward>
  <bridge name='virbr0' stp='on' delay='0'/>
  <mac address='52:54:00:f4:12:cd'/>
  <dns enable='no'/>
  <ip address='192.168.250.1' netmask='255.255.255.0'/>
</network>`

describe('networkXmlFacts', () => {
  it('reads the bridge, MAC, NAT ports and DNS switch', () => {
    expect(networkXmlFacts(xml)).toEqual({
      bridgeStp: true,
      bridgeDelaySeconds: 0,
      mac: '52:54:00:f4:12:cd',
      natPorts: { start: 1024, end: 65535 },
      dns: false
    })
  })

  it('reads missing parts as null and a bare dns element as on', () => {
    expect(networkXmlFacts('<network><dns><host ip="1.2.3.4"/></dns></network>')).toEqual({
      bridgeStp: null,
      bridgeDelaySeconds: null,
      mac: null,
      natPorts: null,
      dns: true
    })
  })
})
