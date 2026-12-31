import { expect, it } from 'vitest'
import { remoteDesktopAddress } from './remote-desktop'

it('writes a host and its port, with brackets around an IPv6 address', () => {
  expect(remoteDesktopAddress({ host: 'office.lan', port: 3389 })).toBe('office.lan:3389')
  expect(remoteDesktopAddress({ host: '192.168.1.20', port: 22 })).toBe('192.168.1.20:22')
  expect(remoteDesktopAddress({ host: 'fd00::20', port: 5900 })).toBe('[fd00::20]:5900')
})
