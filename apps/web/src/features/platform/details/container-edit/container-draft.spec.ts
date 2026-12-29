import { describe, expect, it } from 'vitest'
import {
  changesOf,
  draftOf,
  draftProblems,
  newMount,
  newPort,
  newVariable,
  type ContainerDraft,
  type MountDraft,
  type PortDraft
} from './container-draft'
import { settingValues } from './container-settings.fixture'

const values = settingValues()
const edited = (patch: (draft: ContainerDraft) => Partial<ContainerDraft>, of = values) => {
  const draft = draftOf(of)
  return { ...draft, ...patch(draft) }
}
const changed = (patch: (draft: ContainerDraft) => Partial<ContainerDraft>, of = values) =>
  changesOf(edited(patch, of), of)
const wrong = (patch: (draft: ContainerDraft) => Partial<ContainerDraft>, of = values) =>
  draftProblems(edited(patch, of), of)

const variable = (name: string, value: string) => ({ ...newVariable('new'), name, value })
const port = (own: Partial<PortDraft>) => ({ ...newPort('new'), ...own })
const mount = (own: Partial<MountDraft>) => ({ ...newMount('new'), ...own })

describe('what is sent', () => {
  it('is nothing while nothing has changed', () => {
    expect(changesOf(draftOf(values), values)).toEqual({})
    expect(draftProblems(draftOf(values), values)).toEqual({})
  })

  it('leaves rows out that are still empty', () => {
    const draft = (of: ContainerDraft) => ({
      env: [...of.env, newVariable('a')],
      ports: [...of.ports, newPort('b')],
      mounts: [...of.mounts, newMount('c')]
    })
    expect(changed(draft)).toEqual({})
    expect(wrong(draft)).toEqual({})
  })

  it('names the variables to set and to remove', () => {
    expect(
      changed(({ env }) => ({
        env: [
          ...env
            .filter(({ name }) => name !== 'MODE')
            .map(row => (row.name === 'PATH' ? { ...row, value: '/usr/bin' } : row)),
          variable('NEW', '1')
        ]
      }))
    ).toEqual({ env: { set: { PATH: '/usr/bin', NEW: '1' }, remove: ['MODE'] } })
  })

  it('gives a variable back to the image by removing its own value', () => {
    expect(
      changed(({ env }) => ({ env: env.map(row => (row.name === 'LANG' ? { ...row, value: 'C.UTF-8' } : row)) }))
    ).toEqual({ env: { set: {}, remove: ['LANG'] } })
  })

  it('sees no change in a variable that was removed and typed again', () => {
    expect(
      changed(({ env }) => ({ env: [...env.filter(({ name }) => name !== 'MODE'), variable('MODE', 'live')] }))
    ).toEqual({})
  })

  it('sends every port and every mount when one changed', () => {
    expect(
      changed(({ ports, mounts }) => ({
        ports: [...ports, port({ containerPort: '443', hostIp: '127.0.0.1' })],
        mounts: mounts.map(row => (row.target === '/site' ? { ...row, readOnly: false } : row))
      }))
    ).toEqual({
      ports: [
        { containerPort: 80, protocol: 'tcp', hostIp: null, hostPort: 8080 },
        { containerPort: 443, protocol: 'tcp', hostIp: '127.0.0.1', hostPort: null }
      ],
      mounts: [
        { type: 'volume', source: 'web-data', target: '/data', readOnly: false },
        { type: 'volume', source: null, target: '/cache', readOnly: false },
        { type: 'bind', source: '/srv/site', target: '/site', readOnly: false }
      ]
    })
  })

  it('sends an empty list when the last port goes', () => {
    expect(changed(() => ({ ports: [] }))).toEqual({ ports: [] })
  })

  it('sends no ports or mounts where the container cannot have others', () => {
    const fixed = settingValues({ portsRefusal: 'It uses the network of the host.', mountsRefusal: 'Not here.' })
    expect(changed(() => ({ ports: [], mounts: [] }), fixed)).toEqual({})
  })

  it('sends both limits, and the one that nobody touched as exactly as it was', () => {
    const limited = settingValues({ limits: { memoryBytes: 1_000_000_001, nanoCpus: null } })
    expect(changed(({ limits }) => ({ limits: { ...limits, hasCpus: true, cpus: '1.5' } }), limited)).toEqual({
      limits: { memoryBytes: 1_000_000_001, nanoCpus: 1_500_000_000 }
    })
    expect(changed(({ limits }) => ({ limits: { ...limits, hasMemory: false } }), limited)).toEqual({
      limits: { memoryBytes: null, nanoCpus: null }
    })
  })

  it('counts tries only after a failure', () => {
    const restart = { policy: 'on-failure', hasRetries: true, retries: '5' }
    expect(changed(() => ({ restart }))).toEqual({ restartPolicy: { name: 'on-failure', maximumRetries: 5 } })
    expect(changed(() => ({ restart: { ...restart, policy: 'always' } }))).toEqual({
      restartPolicy: { name: 'always', maximumRetries: 0 }
    })
  })
})

describe('what is wrong', () => {
  it('marks names of variables that cannot be, or are there twice', () => {
    expect(wrong(({ env }) => ({ env: [...env, variable('A=B', '')] }))).toEqual({ 'new.name': 'variableName' })
    expect(wrong(({ env }) => ({ env: [variable('PATH', '/x'), ...env] }))).toEqual({ 'new.name': 'variableTwice' })
    expect(wrong(({ env }) => ({ env: [...env, variable('', 'x')] }))).toEqual({ 'new.name': 'missing' })
  })

  it('marks ports that cannot be, or clash on the host', () => {
    const withPort = (own: Partial<PortDraft>) => wrong(({ ports }) => ({ ports: [...ports, port(own)] }))
    expect(withPort({ hostPort: '90000', containerPort: '0' })).toEqual({
      'new.hostPort': 'port',
      'new.containerPort': 'port'
    })
    expect(withPort({ hostIp: 'example.org', containerPort: '81' })).toEqual({ 'new.hostIp': 'address' })
    expect(withPort({ hostIp: '127.0.0.1', hostPort: '8080', containerPort: '81' })).toEqual({
      'new.hostPort': 'portTwice'
    })
    expect(withPort({ hostPort: '8080', containerPort: '81', protocol: 'udp' })).toEqual({})
  })

  it('marks mounts without a place, or with one that is taken', () => {
    const withMount = (own: Partial<MountDraft>, of = values) =>
      wrong(({ mounts }) => ({ mounts: [...mounts, mount(own)] }), of)
    expect(withMount({ type: 'bind', target: '/x' })).toEqual({ 'new.source': 'missing' })
    expect(withMount({ type: 'bind', source: 'data', target: '/x' })).toEqual({ 'new.source': 'hostPath' })
    expect(withMount({ source: '/srv', target: '/x' })).toEqual({ 'new.source': 'volumeName' })
    expect(withMount({ source: 'v', target: 'x' })).toEqual({ 'new.target': 'target' })
    expect(withMount({ source: 'v', target: '/data/' })).toEqual({ 'new.target': 'targetTwice' })
    expect(withMount({ source: 'v', target: '/run/secret' }, settingValues({ keptMounts: ['/run/secret'] }))).toEqual({
      'new.target': 'targetTwice'
    })
  })

  it('marks limits below the least and above what the host has', () => {
    const limits = { hasMemory: true, memoryMib: '1', hasCpus: true, cpus: '9' }
    expect(wrong(() => ({ limits }))).toEqual({ memoryMib: 'memory', cpus: 'cpus' })
    expect(wrong(() => ({ limits: { ...limits, memoryMib: '', cpus: '' } }))).toEqual({
      memoryMib: 'missing',
      cpus: 'missing'
    })
  })
})
