import { expect, it } from 'vitest'
import { changesEndpoint, draftOf, newRemoteDesktopDraft, readDraft, type MachineLink } from './remote-desktop-draft'
import type { RemoteDesktop } from '@/shared/contracts/remote-desktops'

const saved = {
  name: 'Office PC',
  protocol: 'rdp',
  host: 'office.example.com',
  port: 3389,
  color: null,
  connectsFrom: { hostId: 'local', name: null, state: 'ready' }
} as RemoteDesktop

const typed = { ...newRemoteDesktopDraft, host: ' office.example.com ' }

it('names the fields that cannot be saved', () => {
  expect(readDraft(newRemoteDesktopDraft).invalid).toEqual(['host', 'name'])
  for (const host of ['rdp://office', 'office:3389', 'two words'])
    expect(readDraft({ ...typed, host, name: 'Office' }).invalid).toEqual(['host'])
  for (const port of ['', '0', '65536', '22a']) expect(readDraft({ ...typed, port }).invalid).toEqual(['port'])
  expect(readDraft({ ...typed, name: 'A' }).invalid).toEqual(['name'])
})

it('tells a change of the computer from a change of the name or color', () => {
  const draft = draftOf(saved)
  expect(changesEndpoint(saved, { ...draft, name: 'Desk', color: 'teal' })).toBe(false)
  for (const change of [
    { protocol: 'ssh' },
    { host: 'other.example.com' },
    { port: '3390' },
    { hostId: 'lab' }
  ] as const)
    expect(changesEndpoint(saved, { ...draft, ...change })).toBe(true)
})

const reach = { typedAddresses: true, foundAddresses: 'available' } as const
const link: MachineLink = { reach, hostKind: 'agent', mayType: true, connection: null }
const ssh = { ...newRemoteDesktopDraft, protocol: 'ssh' } as const

it('lets a linked connection leave the address to the host only where the host finds one', () => {
  expect(readDraft(ssh, link)).toMatchObject({ input: { host: '', port: 22, name: 'SSH' }, invalid: [] })
  expect(readDraft(ssh, { ...link, reach: { ...reach, foundAddresses: 'unsupported' } }).invalid).toEqual(['host'])
})

it('does not link the RDP that the machine offers already', () => {
  expect(readDraft(newRemoteDesktopDraft, link)).toMatchObject({ invalid: ['port'], ownRdp: true })
  expect(readDraft({ ...newRemoteDesktopDraft, port: '3390' }, link).invalid).toEqual([])
})

it('lets an account that may not enter an address change only the rest of a connection with one', () => {
  const connection = { ...saved, protocol: 'ssh', port: 22 } as unknown as MachineLink['connection']
  const other = { ...link, mayType: false, connection }
  const draft = { ...ssh, host: saved.host }
  expect(readDraft({ ...draft, name: 'Shell' }, other).invalid).toEqual([])
  expect(readDraft({ ...draft, port: '2222' }, other).invalid).toEqual(['host'])
})
