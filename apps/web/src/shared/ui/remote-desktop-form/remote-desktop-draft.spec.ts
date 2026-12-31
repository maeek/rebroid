import { expect, it } from 'vitest'
import { changesEndpoint, draftOf, newRemoteDesktopDraft, readDraft } from './remote-desktop-draft'
import type { RemoteDesktop } from '@/shared/contracts/remote-desktops'

const saved = {
  name: 'Office PC',
  protocol: 'rdp',
  host: 'office.example.com',
  port: 3389,
  color: null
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
  for (const change of [{ protocol: 'ssh' }, { host: 'other.example.com' }, { port: '3390' }] as const)
    expect(changesEndpoint(saved, { ...draft, ...change })).toBe(true)
})
