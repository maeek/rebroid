// @vitest-environment jsdom

import { describe, expect, it } from 'vitest'
import { domainXmlOutline, domainXmlSectionAt } from './domain-xml-outline'

describe('domain XML navigation', () => {
  it('resolves resource sections and individual devices to their original source ranges', () => {
    const xml = `<domain>
  <memory unit='MiB'>4096</memory>
  <vcpu>4</vcpu>
  <cpu mode='host-model'/>
  <os><type>hvm</type></os>
  <devices>
    <!-- <input type='mouse'/> -->
    <input type='mouse' bus='usb'/>
    <input type='keyboard' bus='usb'/>
    <disk><target dev='vda'/><boot order='1'/></disk>
    <interface><mac address='52:54:00:AB:CD:EF'/></interface>
  </devices>
</domain>`
    const outline = domainXmlOutline(xml)
    const source = (id: string) => outline?.ranges.get(id)?.map(({ start, end }) => xml.slice(start, end))
    expect(source('resource:cpu')).toEqual(['<vcpu>4</vcpu>', "<cpu mode='host-model'/>"])
    expect(source('resource:ram')).toEqual(["<memory unit='MiB'>4096</memory>"])
    expect(source('resource:boot')).toEqual(['<os><type>hvm</type></os>', "<boot order='1'/>"])
    expect(source('input:1')).toEqual(["<input type='keyboard' bus='usb'/>"])
    expect(source('disk:vda')).toEqual(["<disk><target dev='vda'/><boot order='1'/></disk>"])
    expect(source('interface:52:54:00:ab:cd:ef')).toEqual(["<interface><mac address='52:54:00:AB:CD:EF'/></interface>"])
    expect(outline?.devices.map(device => device.id)).toEqual([
      'input:0',
      'input:1',
      'disk:vda',
      'interface:52:54:00:ab:cd:ef'
    ])
    expect(domainXmlSectionAt(outline, xml.indexOf('keyboard'))).toBe('input:1')
    expect(domainXmlSectionAt(outline, xml.indexOf('order='))).toBe('disk:vda')
    expect(domainXmlSectionAt(outline, xml.indexOf('host-model'))).toBe('resource:cpu')
    expect(domainXmlSectionAt(outline, xml.indexOf('<!--'))).toBeNull()
  })

  it('updates device ranges after edits and suspends the outline for malformed documents', () => {
    const xml = '<domain><devices><video/><input type="tablet"/></devices></domain>'
    const range = domainXmlOutline(xml)?.ranges.get('input:0')?.[0]
    expect(range && xml.slice(range.start, range.end)).toBe('<input type="tablet"/>')
    expect(domainXmlOutline(xml.replace('<video/>', '<video>'))).toBeNull()
    expect(domainXmlOutline('<domain>&#999999999;</domain>')).toBeNull()
    expect(domainXmlOutline('<input/>')).toBeNull()
  })
})
