import { expect, it } from 'vitest'
import { changesEndpoint, draftOf, draftValues, newRemoteDesktopDraft, readDraft } from './remote-desktop-draft'
import type { RemoteDesktop } from '@/shared/contracts/remote-desktops'

const saved = {
  name: 'Office PC',
  protocol: 'rdp',
  host: 'office.example.com',
  port: 3389,
  color: null
} as RemoteDesktop

const typed = { ...newRemoteDesktopDraft, host: ' office.example.com ' }

it('takes the port from the protocol and the name from the address until they are typed', () => {
  expect(readDraft(typed)).toEqual({
    input: { protocol: 'rdp', host: 'office.example.com', port: 3389, name: 'office.example.com', color: null },
    invalid: []
  })
  expect(draftValues({ ...typed, protocol: 'ssh' }).port).toBe('22')
  expect(draftValues({ ...typed, protocol: 'vnc', port: '5901', name: 'Office PC' })).toMatchObject({
    port: '5901',
    name: 'Office PC'
  })
})

it('names the fields that cannot be saved', () => {
  expect(readDraft(newRemoteDesktopDraft).invalid).toEqual(['host', 'name'])
  for (const host of ['rdp://office', 'office:3389', 'two words'])
    expect(readDraft({ ...typed, host, name: 'Office' }).invalid).toEqual(['host'])
  for (const port of ['', '0', '65536', '22a']) expect(readDraft({ ...typed, port }).invalid).toEqual(['port'])
  expect(readDraft({ ...typed, name: 'A' }).invalid).toEqual(['name'])
})

it('starts from what is saved, and keeps following the protocol where the port was the usual one', () => {
  const draft = draftOf(saved)
  expect(draft).toEqual({ protocol: 'rdp', host: 'office.example.com', port: null, name: 'Office PC', color: null })
  expect(draftOf({ ...saved, port: 3390 }).port).toBe('3390')
})

it('keeps the chosen color', () => {
  const draft = draftOf({ ...saved, color: 'teal' })
  expect(readDraft(draft).input.color).toBe('teal')
  expect(readDraft({ ...draft, color: null }).input.color).toBeNull()
})

it('tells a change of the computer from a change of the name or color', () => {
  const draft = draftOf(saved)
  expect(changesEndpoint(saved, { ...draft, name: 'Desk', color: 'teal' })).toBe(false)
  for (const change of [{ protocol: 'ssh' }, { host: 'other.example.com' }, { port: '3390' }] as const)
    expect(changesEndpoint(saved, { ...draft, ...change })).toBe(true)
})
