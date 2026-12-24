import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { agentHost, connectedState, localHost, sshHost } from './host-fixtures'
import {
  agentServesDocker,
  authorizedKeysCommand,
  connectStages,
  filterHosts,
  hostActionBlock,
  hostFiltersFromParams,
  hostFiltersSearch,
  hostsFor,
  noHostFilters
} from './host-model'

const line =
  'restrict,port-forwarding,from="10.0.0.5",command="virt-ssh-helper qemu:///system" ssh-ed25519 AAAA rebroid-lab'

it('knows whether the agent that is connected now serves Docker', () => {
  const agent = { version: '0.9.0', address: '192.0.2.10', duplicate: null }
  expect(agentServesDocker({ agent: { ...agent, services: ['libvirt', 'engine'] } })).toBe(true)
  expect(agentServesDocker({ agent: { ...agent, services: ['libvirt'] } })).toBe(false)
  expect(agentServesDocker({ agent })).toBe(false)
  expect(agentServesDocker({ agent: null })).toBe(false)
})

describe('authorizedKeysCommand', () => {
  it('creates the directory and file with the right permissions and adds the line once', () => {
    const home = mkdtempSync(join(tmpdir(), 'rebroid-ak-'))
    const run = () => execFileSync('sh', ['-c', authorizedKeysCommand(line)], { env: { ...process.env, HOME: home } })
    run()
    run()
    expect(readFileSync(join(home, '.ssh', 'authorized_keys'), 'utf8')).toBe(`${line}\n`)
    const mode = (path: string) => execFileSync('sh', ['-c', `ls -ld ${path}`], { encoding: 'utf8' }).slice(0, 10)
    expect(mode(join(home, '.ssh'))).toBe('drwx------')
    expect(mode(join(home, '.ssh', 'authorized_keys'))).toBe('-rw-------')
    rmSync(home, { recursive: true })
  })

  it('quotes a single quote so the line stays one argument', () => {
    expect(authorizedKeysCommand("a'b")).toContain(`'a'\\''b'`)
  })
})

describe('connectStages', () => {
  const statuses = (host: ReturnType<typeof sshHost>) => connectStages(host).map(stage => stage.status)

  it('marks every stage done for a connected host', () => {
    expect(statuses(sshHost('a', connectedState))).toEqual(['done', 'done', 'done', 'done'])
  })

  it('stops at the stage the failure belongs to', () => {
    const failed = (code: string) =>
      statuses(sshHost('a', { state: 'unreachable', reason: { code, message: 'x' } } as never))
    expect(failed('connect-timeout')).toEqual(['failed', 'pending', 'pending', 'pending'])
    expect(failed('authentication-failed')).toEqual(['done', 'done', 'failed', 'pending'])
    expect(failed('protocol-error')).toEqual(['done', 'done', 'done', 'failed'])
  })
})

describe('host filters and actions', () => {
  const lab = agentHost('lab', connectedState)
  const off = agentHost('off', { state: 'disabled' })

  it('reads known filters from the URL and ignores unknown values', () => {
    const filters = hostFiltersFromParams(new URLSearchParams('kind=agent&state=bogus'))
    expect(filters).toEqual({ kind: 'agent', state: 'all' })
    expect(hostFiltersSearch('a=1&kind=agent', noHostFilters)).toBe('a=1')
    expect(hostFiltersSearch('', { ...noHostFilters, state: 'not-enrolled' })).toBe('state=not-enrolled')
  })

  it('filters by kind and state together', () => {
    const hosts = [localHost, lab, off]
    expect(filterHosts(hosts, noHostFilters)).toEqual(hosts)
    expect(filterHosts(hosts, { ...noHostFilters, kind: 'agent' })).toEqual([lab, off])
    expect(filterHosts(hosts, { kind: 'agent', state: 'connected' })).toEqual([lab])
  })

  it('reconnects only SSH hosts that are enabled', () => {
    const ssh = sshHost('ssh', connectedState)
    const sshOff = sshHost('ssh-off', { state: 'disabled' })
    expect(hostActionBlock(sshOff, 'reconnect')).toBe('disabled')
    expect(hostsFor([localHost, lab, ssh, sshOff], 'reconnect')).toEqual([ssh])
    expect(filterHosts([localHost, lab, ssh], { ...noHostFilters, kind: 'ssh' })).toEqual([ssh])
  })

  it('names why an action cannot run', () => {
    expect(hostActionBlock(localHost, 'disable')).toBe('local')
    expect(hostActionBlock(lab, 'enable')).toBe('alreadyEnabled')
    expect(hostActionBlock(off, 'disable')).toBe('alreadyDisabled')
    expect(hostActionBlock(lab, 'disable')).toBeNull()
  })
})
