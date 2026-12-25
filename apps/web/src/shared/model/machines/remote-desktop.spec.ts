import { expect, it } from 'vitest'
import { parseRemoteDesktopRecentId, remoteDesktopAddress, remoteDesktopRecentId } from './remote-desktop'

it('writes a host and its port, with brackets around an IPv6 address', () => {
  expect(remoteDesktopAddress({ host: 'office.lan', port: 3389 })).toBe('office.lan:3389')
  expect(remoteDesktopAddress({ host: '192.168.1.20', port: 22 })).toBe('192.168.1.20:22')
  expect(remoteDesktopAddress({ host: 'fd00::20', port: 5900 })).toBe('[fd00::20]:5900')
})

it('reads its own recent ids back and no others', () => {
  expect(parseRemoteDesktopRecentId(remoteDesktopRecentId('desktop-1'))).toBe('desktop-1')
  for (const id of ['remote:', 'vm:local:desktop-1', 'desktop-1']) expect(parseRemoteDesktopRecentId(id)).toBeNull()
})
