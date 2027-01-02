import { beforeEach, describe, expect, it, vi } from 'vitest'
import { writeAccessRules } from '@/server/persistence/access-rules-repository'
import { defaultAccessRules } from '@/shared/model/settings/access-rules'
import { rulesOfPreset } from '@/shared/model/settings/assistant-rules'
import { usePublicMachineApi } from '@/test/public-machine-api'
import { publicApiDocument } from './openapi'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/server', async importOriginal => ({
  ...(await importOriginal<typeof import('next/server')>()),
  connection: vi.fn()
}))

const poolUuid = '7f0c9a52-8f0e-4b8c-9a3e-0d8f8f6f0c01'
const networkUuid = '7f0c9a52-8f0e-4b8c-9a3e-0d8f8f6f0c02'
const host = {
  id: 'lab',
  name: 'Lab',
  color: 'blue',
  kind: 'ssh',
  enabled: true,
  virtualMachines: true,
  docker: true,
  remoteDesktops: false,
  agent: null,
  openEnrolment: null,
  ssh: {
    address: 'kvm1.example.com',
    port: 22,
    username: 'root',
    pinnedFingerprint: 'SHA256:pinned',
    presentedFingerprint: null,
    keyAuthorized: true
  },
  state: { state: 'connected' }
}
const readStatus = {
  hostId: 'lab',
  name: 'Lab',
  kind: 'ssh',
  state: 'connected',
  available: true,
  stale: false,
  refreshedAt: null
}
const network = {
  hostId: 'lab',
  uuid: networkUuid,
  name: 'nat0',
  state: 'inactive',
  autostart: false,
  forward: 'nat',
  bridge: null,
  ipRanges: []
}
const pool = {
  hostId: 'lab',
  uuid: poolUuid,
  name: 'images',
  state: 'running',
  autostart: true,
  capacityBytes: 10,
  allocationBytes: 5,
  availableBytes: 5,
  type: 'dir',
  path: '/images'
}
const root = '/virtual-machines/hosts'

describe('hosts through the public API', () => {
  const api = usePublicMachineApi()
  const { send, tokenFor } = api

  beforeEach(() => {
    api.answers[`GET ${root}`] = [host]
  })

  it('lists hosts without the keys of SSH, and what one of them has', async () => {
    const credential = tokenFor(['hosts:read'])
    const list = await send(credential, 'GET', '/hosts')
    expect(list).toMatchObject({ status: 200, body: [{ id: 'lab', ssh: { address: 'kvm1.example.com' } }] })
    expect(JSON.stringify(list.body)).not.toContain('SHA256')
    expect((await send(credential, 'GET', '/hosts/lab')).body).toMatchObject({ id: 'lab', capacity: null })
    const kib = { totalKib: 4, freeKib: 1, buffersKib: 1, cachedKib: 1 }
    api.answers[`GET ${root}/lab/resources`] = {
      collectedAt: '2026-01-01T00:00:00.000Z',
      cpuCount: 8,
      cpu: { userNs: 1, kernelNs: 1, idleNs: 1, iowaitNs: 1 },
      memory: kib
    }
    expect((await send(credential, 'GET', '/hosts/lab')).body).toMatchObject({
      capacity: { cpuCount: 8, memoryUsedBytes: 1024, memoryTotalBytes: 4096 }
    })
    expect((await send(credential, 'PATCH', '/hosts/lab', { name: 'Other' })).status).toBe(403)
  })

  it('adds a host with an agent only', async () => {
    const credential = tokenFor(['hosts:write'])
    const enrolment = { command: 'docker run', compose: 'services:', expiresAt: '2026-01-01T00:00:00.000Z' }
    api.answers[`POST ${root}`] = { host: { ...host, kind: 'agent', ssh: null }, enrolment, publicKey: null }
    const ssh = { kind: 'ssh', name: 'Lab', address: 'kvm1.example.com', username: 'root' }
    expect((await send(credential, 'POST', '/hosts', ssh)).status).toBe(400)
    const agent = { name: 'Lab', address: 'https://rebroid.example.com' }
    expect(await send(credential, 'POST', '/hosts', agent)).toMatchObject({ status: 201, body: { enrolment } })
    expect(api.changes).toEqual([
      {
        path: `POST ${root}`,
        body: { kind: 'agent', ...agent, virtualMachines: true, docker: false, containerWorkspaces: false }
      }
    ])
  })

  it('answers with the one network or pool that it changed, and passes a refusal on', async () => {
    const credential = tokenFor(['hosts:write'])
    const start = `POST ${root}/lab/networks/${networkUuid}/actions/start`
    api.answers[start] = { host: readStatus, network: { ...network, state: 'active' } }
    expect(await send(credential, 'POST', `/hosts/lab/networks/${networkUuid}/start`)).toMatchObject({
      status: 200,
      body: { uuid: networkUuid, state: 'active' }
    })
    api.answers[start] = Response.json({ message: 'Already active.', code: 'conflict' }, { status: 409 })
    expect((await send(credential, 'POST', `/hosts/lab/networks/${networkUuid}/start`)).status).toBe(409)
  })

  it('says which machines use a volume, and deletes one whose name no path can hold', async () => {
    const volume = (name: string) => ({
      hostId: 'lab',
      poolUuid,
      name,
      format: 'qcow2',
      capacityBytes: 1,
      allocationBytes: 1
    })
    const volumes = `${root}/lab/storage-pools/${poolUuid}/volumes`
    api.answers[`GET ${root}/lab/storage-pools`] = { host: readStatus, pools: [pool] }
    api.answers[`GET ${volumes}`] = {
      host: readStatus,
      poolUuid,
      volumes: [volume('web disk.qcow2'), volume('tools.iso')],
      guestTools: ['tools.iso'],
      refreshedAt: null
    }
    api.answers[`GET ${root}/lab/machine-hardware`] = { host: readStatus, machines: [] }
    const path = `/hosts/lab/storage-pools/${poolUuid}/volumes`
    expect((await send(tokenFor(['hosts:read']), 'GET', `${path}?pageSize=1`)).body).toMatchObject({
      total: 2,
      items: [{ name: 'tools.iso', guestTools: true, usedBy: [] }]
    })
    api.answers[`DELETE ${volumes}/web%20disk.qcow2`] = new Response(null, { status: 204 })
    const removed = await send(tokenFor(['hosts:write']), 'POST', `${path}/delete`, { name: 'web disk.qcow2' })
    expect(removed).toMatchObject({ status: 200, body: { done: true } })
  })

  it('holds an assistant to the rules for hosts', async () => {
    const assistant = api.connect()
    const rename = () => api.ask(assistant, 'PATCH', '/hosts/lab', { name: 'Other' })
    api.answers[`PATCH ${root}/lab`] = { ...host, name: 'Other' }
    expect(await rename()).toMatchObject({
      status: 403,
      body: { error: { message: expect.stringContaining('host.write') } }
    })
    writeAccessRules({ ...defaultAccessRules, assistantRules: rulesOfPreset('everything') })
    expect(await rename()).toMatchObject({ status: 200, body: { name: 'Other' } })
  })

  it('describes everything without references that lead nowhere', () => {
    expect(JSON.stringify(publicApiDocument().paths)).not.toContain('#/$defs/')
  })
})
