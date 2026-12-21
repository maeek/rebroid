import { describe, expect, it } from 'vitest'
import { child, parseXml } from './domain-xml'

describe('parseXml', () => {
  it('reads elements, attributes, text and entities', () => {
    const root = parseXml(`<?xml version='1.0'?>
<!-- note -->
<domain type='kvm'>
  <name>a &amp; b</name>
  <os><type arch="x86_64" machine='pc-q35-6.2'>hvm</type><loader readonly='yes'/></os>
</domain>`)
    expect(root?.attributes).toEqual({ type: 'kvm' })
    expect(child(root ?? undefined, 'name')?.text).toBe('a & b')
    const type = child(child(root ?? undefined, 'os'), 'type')
    expect(type).toMatchObject({ text: 'hvm', attributes: { arch: 'x86_64', machine: 'pc-q35-6.2' } })
  })

  it('refuses XML that is not well formed', () => {
    expect(parseXml('<a><b></a>')).toBeNull()
    expect(parseXml('<a>')).toBeNull()
    expect(parseXml('<a/><b/>')).toBeNull()
  })
})
