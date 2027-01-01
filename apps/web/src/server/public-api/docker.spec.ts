import { requestSourceHeader, requestSources } from '@rebroid/core/access/headers'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { writeAccessRules } from '@/server/persistence/access-rules-repository'
import { defaultAccessRules } from '@/shared/model/settings/access-rules'
import { previewFeature } from '@/shared/testing/preview-features'
import { usePublicMachineApi } from '@/test/public-machine-api'
import { dockerOperations } from './docker'
import type { ApiTokenScope } from '@/shared/contracts/api-token'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/server', async importOriginal => ({
  ...(await importOriginal<typeof import('next/server')>()),
  connection: vi.fn()
}))
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }))

const remote = '6c0f3cb4-3c43-4b4f-9a43-58e0ad7b4f10'
const scopes: ApiTokenScope[] = ['docker:read', 'docker:write', 'containers:use']
const upstream = '/platform/docker/hosts/local'

const host = (id: string, state: string) => ({
  id,
  name: id === 'local' ? 'This host' : 'lab',
  isLocal: id === 'local',
  state,
  reason: null,
  since: null,
  engine: null
})
const container = (name: string, labels: Record<string, string> = {}, state = 'running') => ({
  id: name,
  shortId: name,
  names: [name],
  state,
  managed: false,
  orphaned: false,
  applicationId: null,
  component: null,
  labels,
  image: `${name}:1`,
  imageId: 'sha256:1',
  command: 'serve',
  createdAt: '2026-01-01T00:00:00.000Z',
  status: 'Up 3 hours',
  ports: [],
  networks: [],
  ownService: false,
  update: null,
  updateReference: null,
  updateCheckedAt: null,
  usage: null
})

describe('Docker through the public API', () => {
  const api = usePublicMachineApi()
  const { send, tokenFor } = api
  let sources: (string | null)[]

  beforeEach(() => {
    sources = []
    const answer = globalThis.fetch
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      sources.push(new Headers(init?.headers).get(requestSourceHeader))
      return answer(url, init)
    })
    Object.assign(api.answers, {
      'GET /platform/docker/hosts': [host('local', 'connected'), host(remote, 'unreachable')],
      [`GET ${upstream}/containers`]: [
        container('web', { 'com.docker.compose.project': 'shop' }),
        container('db', { 'com.docker.compose.project': 'shop' }, 'exited'),
        container('device', { 'com.rebroid.managed': 'true' })
      ]
    })
  })

  it('finds containers by project and state, and names the hosts that did not answer', async () => {
    const list = (query: string) => send(tokenFor(['docker:read']), 'GET', `/docker/containers?${query}`)
    expect((await list('project=shop&state=running')).body).toMatchObject({
      total: 1,
      items: [{ hostId: 'local', id: 'web', name: 'web', project: 'shop', belongsToRebroid: false }],
      unavailableHosts: [{ id: remote, name: 'lab' }]
    })
    expect((await list('search=device')).body).toMatchObject({ items: [{ id: 'device', belongsToRebroid: true }] })
    expect((await list('hostId=elsewhere')).status).toBe(400)
  })

  it('covers secrets in the details, the settings and the log of a container', async () => {
    Object.assign(api.answers, {
      [`GET ${upstream}/containers/web`]: {
        container: container('web', { 'app.token': 'hunter2' }),
        inspect: {
          Config: { Env: ['DB_PASSWORD=hunter2', 'MODE=fast'], Cmd: ['serve', '--password', 'hunter2'] },
          State: { Error: 'PASSWORD=hunter2 is wrong' }
        },
        relatedImage: null,
        relatedNetworks: [],
        access: null
      },
      [`GET ${upstream}/containers/web/logs`]: {
        source: 'container',
        collectedAt: '2026-01-01T00:00:00.000Z',
        entries: [{ stream: 'stdout', timestamp: null, text: 'postgres://app:hunter2@db/app' }]
      },
      [`GET ${upstream}/containers/web/settings`]: {
        editRefusal: null,
        copyRefusal: null,
        values: {
          name: 'web',
          running: true,
          composeProject: null,
          image: { reference: 'web:1', hasMoved: false, ports: [], labels: [], volumes: [] },
          env: [{ name: 'DB_PASSWORD', value: 'hunter2', imageValue: 'hunter2' }],
          ports: [],
          keptPorts: [],
          publishesAllPorts: false,
          portsRefusal: null,
          mounts: [],
          keptMounts: [],
          mountsRefusal: null,
          limits: { memoryBytes: null, nanoCpus: null },
          restartPolicy: { name: 'no', maximumRetries: 0 },
          host: { cpus: null, memoryBytes: null }
        }
      }
    })
    const credential = tokenFor(['docker:read'])
    for (const part of ['', '/logs', '/settings']) {
      const { status, body } = await send(credential, 'GET', `/docker/hosts/local/containers/web${part}`)
      expect(status, part).toBe(200)
      expect(JSON.stringify(body)).not.toContain('hunter2')
    }
  })

  it('searches a log only for what it shows of it', async () => {
    const entry = (stream: string, text: string) => ({ stream, timestamp: null, text })
    api.answers[`GET ${upstream}/containers/web/logs`] = {
      source: 'container',
      collectedAt: '2026-01-01T00:00:00.000Z',
      entries: [
        entry('stderr', 'connect postgres://app:hunter2@db failed'),
        entry('stdout', 'connect again'),
        entry('stderr', 'connect failed')
      ]
    }
    const log = async (query: string) =>
      (await send(tokenFor(['docker:read']), 'GET', `/docker/hosts/local/containers/web/logs?${query}`)).body
    expect(await log('search=hunter2')).toMatchObject({ entries: [] })
    expect(await log('search=CONNECT&stream=stderr&lines=1')).toMatchObject({ entries: [{ text: 'connect failed' }] })
  })

  it('tells the orchestrator that a token asks, and passes its refusal on', async () => {
    const message = 'This container belongs to Rebroid.'
    api.answers[`POST ${upstream}/containers/web/restart`] = { id: 'web', changed: true }
    api.answers[`POST ${upstream}/containers/app/kill`] = Response.json({ code: 'conflict', message }, { status: 409 })
    const credential = tokenFor(['containers:use', 'docker:write'])
    const restart = () => send(credential, 'POST', '/docker/hosts/local/containers/web/restart')
    expect(
      (await send(tokenFor(['containers:use']), 'POST', '/docker/hosts/local/containers/web/restart')).status
    ).toBe(403)
    expect((await restart()).status).toBe(403)
    expect(api.changes).toEqual([])
    writeAccessRules({ ...defaultAccessRules, dockerContainers: true })
    expect(await restart()).toMatchObject({
      status: 200,
      body: { id: 'web', changed: true }
    })
    expect(await send(credential, 'POST', '/docker/hosts/local/containers/app/kill')).toMatchObject({
      status: 409,
      body: { error: { message } }
    })
    expect(new Set(sources)).toEqual(new Set([requestSources.token]))
  })

  it('asks for the scope of each operation', async () => {
    const path = '/docker/hosts/local/containers/web'
    expect((await send(tokenFor(['docker:write']), 'POST', `${path}/stop`)).status).toBe(403)
    expect((await send(tokenFor(['docker:read', 'containers:use']), 'DELETE', path)).status).toBe(403)
    expect(api.changes).toEqual([])
  })

  it('edits with the checks of the console, and never stores a covered value', async () => {
    const edit = (changes: object) =>
      send(tokenFor(scopes), 'POST', '/docker/hosts/local/containers/web/edits', { changes })
    for (const changes of [
      { privileged: true },
      { env: { set: { DB_PASSWORD: '••••••••' }, remove: [] } },
      { mounts: [{ type: 'bind', source: 'relative', target: '/data', readOnly: false }] }
    ])
      expect((await edit(changes)).status).toBe(400)
    expect(api.changes).toEqual([])
    api.answers[`POST ${upstream}/container-edits`] = { id: 'job' }
    const changes = { env: { set: { MODE: 'slow' }, remove: [] } }
    expect(await edit(changes)).toMatchObject({ status: 202, body: { id: 'job' } })
    expect(api.changes).toEqual([
      { path: `POST ${upstream}/container-edits`, body: { containerId: 'web', changes, acceptNewImage: false } }
    ])
  })

  it('pulls no other image over one of Rebroid itself', async () => {
    const pull = (image: string) => send(tokenFor(scopes), 'POST', '/docker/hosts/local/image-pulls', { image })
    expect((await pull('ghcr.io/someone/rebroid/app:latest')).status).toBe(409)
    expect(api.changes).toEqual([])
    api.answers['POST /platform/container-images/pulls'] = {
      id: remote,
      image: 'docker.io/nginx:latest',
      hostId: 'local',
      phase: 'queued'
    }
    expect(await pull('nginx:latest')).toMatchObject({ status: 202, body: { id: remote, replacesId: null } })
    expect(api.changes).toMatchObject([{ body: { hostId: 'local', image: 'docker.io/nginx:latest' } }])
  })

  it('holds an assistant to the rule for containers in a clean-up too', async () => {
    writeAccessRules({
      ...defaultAccessRules,
      assistantRules: {
        ...defaultAccessRules.assistantRules,
        'docker.read': true,
        'docker.removeData': true,
        'docker.remove': false
      }
    })
    const run = '/platform/docker/clean-up/run'
    const removed = { containers: 0, networks: 0, images: 0, volumes: 0, buildCacheBytes: null }
    api.answers[`POST ${run}`] = { state: 'running', chosen: 1, removed, finishedAt: null }
    const cleanUp = (body: object) =>
      send(tokenFor([...scopes, 'machines:control']), 'POST', '/docker/clean-up/run', body)
    expect((await cleanUp({ containers: ['web'] })).status).toBe(403)
    expect(api.changes).toEqual([])
    expect((await cleanUp({ volumes: ['data'] })).status).toBe(202)
    expect(api.changes).toMatchObject([{ body: { containers: [], volumes: ['data'] } }])
    // The nightly clean-up follows the settings, so they need what it does.
    const settings = {
      containers: { include: false, days: 7 },
      networks: { include: false, days: 7 },
      images: { include: true, scope: 'all', days: 0 },
      volumes: { include: false },
      buildCache: { include: false, days: 7 }
    }
    const saved = await send(tokenFor([...scopes, 'machines:control']), 'PATCH', '/docker/clean-up/settings', settings)
    expect(saved).toMatchObject({
      status: 403,
      body: { error: { message: expect.stringContaining('(docker.remove)') } }
    })
    expect(api.changes).toHaveLength(1)
  })

  it('is not there while Docker is off', async () => {
    api.answers['GET /features'] = {
      revision: 1,
      features: [{ ...previewFeature('feature.docker', 'automations'), enabled: false, effective: false }]
    }
    for (const { method, path } of dockerOperations) {
      if (method !== 'GET') continue
      const { status } = await send(tokenFor(scopes), method, path.replace(/\{\w+\}/g, 'local'))
      expect(status, path).toBe(404)
    }
    expect(api.reads.filter(({ path }) => path.includes('docker'))).toEqual([])
  })
})
