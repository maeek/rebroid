import { describe, expect, it } from 'vitest'
import { machineNamed, unreadHosts, type NamedMachine } from './machine-names'

const uuid = 'a0000000-0000-4000-8000-000000000001'
const [first, second] = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222']
const device = (name: string, id: string): NamedMachine => ({ name, target: { kind: 'device', id } })
const machines: NamedMachine[] = [
  { name: 'debian', target: { kind: 'virtual-machine', hostId: 'lab', uuid } },
  device('Pixel', first),
  device('Pixel', second),
  device(`lab/${uuid}`, '33333333-3333-4333-8333-333333333333'),
  { name: 'web', target: { kind: 'container', name: 'web' } }
]

describe('a machine by its name', () => {
  it('is the one with exactly this name, or with this id', () => {
    expect(machineNamed(machines, 'debian')).toBe(machines[0])
    expect(machineNamed(machines, second)).toBe(machines[2])
    expect(machineNamed(machines, 'container/web')).toBe(machines[4])
    expect(() => machineNamed(machines, 'Debian')).toThrow('No machine has this name or id. The closest: "debian"')
  })

  it('cannot take the place of another one by calling itself like its id', () => {
    expect(machineNamed(machines, `lab/${uuid}`)).toBe(machines[0])
  })

  it('is refused with the ids when two have the name', () => {
    expect(() => machineNamed(machines, 'Pixel')).toThrow(
      `2 machines have this name. Send the id of the one you mean: ${first}, ${second}.`
    )
  })

  it('is refused when another name reads the same', () => {
    const twins = [device('db', first), device('db\u200B', second)]
    expect(() => machineNamed(twins, 'db')).toThrow('2 machines have this name.')
  })

  it('is refused while another one with the name could be among those that were not read', () => {
    const unread = ['virtual machines on lab']
    expect(() => machineNamed(machines, 'debian', unread)).toThrow(`Send the id lab/${uuid} if you mean that one.`)
    expect(() => machineNamed(machines, 'fedora', unread)).toThrow('Send an id, or try again.')
    expect(machineNamed(machines, first, unread)).toBe(machines[1])
  })

  it('does not wait for a host that an administrator turned off', () => {
    const host = {
      hostId: 'lab',
      name: 'lab',
      kind: 'agent',
      available: false,
      stale: false,
      refreshedAt: null
    } as const
    expect(unreadHosts([{ ...host, state: 'disabled' }])).toEqual([])
    expect(
      unreadHosts([
        { ...host, state: 'unreachable' },
        { ...host, state: 'connected', available: true }
      ])
    ).toEqual(['virtual machines on lab'])
  })
})
