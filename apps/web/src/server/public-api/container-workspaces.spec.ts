import { beforeEach, describe, expect, it, vi } from 'vitest'
import { issueApiToken } from '@/server/auth/api-tokens'
import { userService } from '@/server/auth/user'
import { writeAccessRules } from '@/server/persistence/access-rules-repository'
import { apiTokenScopes, type ApiTokenScope } from '@/shared/contracts/api-token'
import { defaultAccessRules } from '@/shared/model/settings/access-rules'
import { defaultUserGroupId } from '@/shared/permissions/effective-access'
import { previewFeature } from '@/shared/testing/preview-features'
import { definitionFor, features, runId, usePublicMachineApi, workflowId } from '@/test/public-machine-api'
import { createTestSessionIdentity } from '@/test/test-administrator'
import { publicApiDocument } from './openapi'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/server', async importOriginal => ({
  ...(await importOriginal<typeof import('next/server')>()),
  connection: vi.fn()
}))

const target = { kind: 'container-workspace', id: '7f0c9a52-8f0e-4b8c-9a3e-0d8f8f6f0c01' } as const
const olderScopes = apiTokenScopes.filter(scope => !scope.startsWith('container-workspaces:'))

const workspace = (id: string, name: string) => ({
  id,
  name,
  color: null,
  ownerUserId: 'admin',
  server: { id: 'local', name: null, state: 'ready' },
  state: 'running',
  template: { id: 't', name: 'Browser' },
  keepsHome: true,
  cleanRun: false,
  idleLimit: { minutes: null, inheritedMinutes: null, own: false },
  image: { id: 'firefox', name: 'Firefox', digest: 'sha256:1', selkiesVersion: '1', updateAvailable: false },
  files: { uploads: true, downloads: true },
  memoryMb: 2048,
  cpus: 2,
  pull: null,
  problem: null,
  lastViewedAt: null,
  stopsAt: null,
  usedByWorkflow: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z'
})

describe('workflows on container workspaces through the public API', () => {
  const api = usePublicMachineApi()
  const { send, tokenFor } = api
  const runs = `/workflows/${workflowId}/runs`

  beforeEach(() => {
    api.answers['GET /features'] = {
      ...features,
      features: [...features.features, previewFeature('feature.container-workspaces', 'automations')]
    }
    api.answers[`GET /automations/${workflowId}`] = {
      ...(api.answers[`GET /automations/${workflowId}`] as object),
      definition: definitionFor('container-workspace'),
      machineInputs: [{ key: 'machine', type: 'container-workspace' }]
    }
  })

  it('starts a run with the scope for them, and refuses a token without it', async () => {
    expect(await send(tokenFor(olderScopes), 'POST', runs, { target })).toMatchObject({
      status: 403,
      body: { error: { message: 'This token needs the scope container-workspaces:use.' } }
    })
    expect(api.changes).toEqual([])
    expect(await send(tokenFor(apiTokenScopes), 'POST', runs, { target })).toMatchObject({
      status: 202,
      body: { id: runId }
    })
    expect(api.changes).toEqual([
      {
        path: `POST /automations/${workflowId}/api-runs`,
        body: { target, ownerUserId: 'admin', apiTokenId: expect.any(String) }
      }
    ])
  })

  it('refuses the options of a device', async () => {
    const answer = await send(tokenFor(apiTokenScopes), 'POST', runs, { target, startPolicy: 'start-if-needed' })
    expect(answer.status).toBeGreaterThanOrEqual(400)
    expect(answer.body.error?.message).toBe('Container workspaces take no attachment, startup or profile options.')
    expect(api.changes).toEqual([])
  })

  it('needs the read scope to list them, and names each as a run takes it', async () => {
    api.answers['GET /container-workspaces'] = {
      workspaces: [workspace('7f0c9a52-8f0e-4b8c-9a3e-0d8f8f6f0c02', 'VS Code'), workspace(target.id, 'Firefox')]
    }
    expect((await send(tokenFor(olderScopes), 'GET', '/container-workspaces')).status).toBe(403)
    expect(
      await send(tokenFor(['container-workspaces:read']), 'GET', '/container-workspaces?pageSize=1')
    ).toMatchObject({
      status: 200,
      body: { items: [{ target, name: 'Firefox', state: 'running', template: 'Browser' }], total: 2 }
    })
  })
})

describe('managing container workspaces through the public API', () => {
  const api = usePublicMachineApi()
  const { send, tokenFor } = api
  const path = `/container-workspaces/${target.id}`
  const mine = workspace(target.id, 'Firefox')
  const templateId = '3d5e1b7a-2c4f-4a6b-8d9e-0f1a2b3c4d01'
  const templates = '/container-workspaces/templates'
  const settings = {
    memoryMb: 2048,
    cpus: 2,
    idleMinutes: null,
    clipboard: true,
    uploads: true,
    downloads: true,
    network: { internet: true, localNetworks: ['192.168.1.0/24'], allLocalNetworks: false, egressGatewayId: null },
    appArguments: '',
    environment: [
      { name: 'API_TOKEN', value: 'nobody-else-sees' },
      { name: 'THEME', value: 'dark' }
    ],
    command: []
  }
  const template = {
    id: templateId,
    name: 'Kiosk',
    description: '',
    enabled: false,
    image: { id: 'firefox', name: 'Firefox', category: 'browsers', downloadMb: null },
    home: 'kept',
    containersPerUser: 1,
    idleMinutes: null,
    needsFirewall: false,
    management: { audience: 'everyone', groupIds: [], imageReference: null, servers: null, settings, containers: 0 },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  }
  const reader = () => tokenFor(['container-workspaces:read'])
  const user = () => tokenFor(['container-workspaces:use', 'container-workspaces:write'])
  const writer = () => tokenFor(['container-workspaces:read', 'container-workspaces:write'])

  beforeEach(() => {
    api.answers['GET /features'] = {
      ...features,
      features: [...features.features, previewFeature('feature.container-workspaces', 'automations')]
    }
    api.answers['GET /container-workspaces'] = {
      workspaces: [mine, { ...workspace(templateId, 'Gimp'), ownerUserId: 'somebody' }]
    }
    api.answers[`GET ${path}`] = mine
    api.answers[`POST ${path}/stop`] = mine
    api.answers[`POST ${path}/delete`] = mine
    api.answers['GET /container-workspaces/catalog'] = {
      images: [
        {
          id: 'firefox',
          name: 'Firefox',
          category: 'browsers',
          description: '',
          registry: null,
          digest: '',
          pinnedOn: null,
          takesArguments: true,
          downloadMb: null,
          defaults: { memoryMb: 1024, cpus: 1 }
        }
      ],
      limits: { maxOpen: 2, maxCpus: 4, maxMemoryMb: 8192 },
      idleMinutes: 60,
      firewallMissing: false,
      relayInstalled: true
    }
    api.answers[`GET ${templates}/${templateId}`] = template
    api.answers[`PUT ${templates}/${templateId}`] = template
    api.answers[`POST ${templates}`] = template
  })

  it('documents them without references that its document does not have', () => {
    const paths = Object.entries(publicApiDocument().paths).filter(([name]) =>
      /\/(container-workspaces|remote-desktops)/.test(name)
    )
    expect(paths.length).toBeGreaterThan(10)
    expect(JSON.stringify(paths)).not.toContain('#/$defs')
  })

  it('lists those of others only for an administrator who asks', async () => {
    const totals = async (query = '') => (await send(reader(), 'GET', `/container-workspaces${query}`)).body
    expect(await totals()).toMatchObject({ total: 1 })
    expect(await totals('?owner=all')).toMatchObject({ total: 2 })
  })

  it('stops a container that keeps its files, and another only when told that they go', async () => {
    expect((await send(reader(), 'POST', `${path}/stop`)).status).toBe(403)
    // It was for workflows alone before, and still gives nothing without another scope.
    expect((await send(tokenFor(['container-workspaces:use']), 'POST', `${path}/stop`)).status).toBe(403)
    expect((await send(user(), 'POST', `${path}/stop`)).status).toBe(202)
    for (const loses of [{ keepsHome: false }, { cleanRun: true }]) {
      api.changes = []
      api.answers[`GET ${path}`] = { ...mine, ...loses }
      expect((await send(user(), 'POST', `${path}/stop`)).status).toBe(409)
      expect(api.changes).toEqual([])
      expect((await send(user(), 'POST', `${path}/stop`, { deleteFiles: true })).status).toBe(202)
      expect(api.changes).toHaveLength(1)
    }
  })

  it('creates none for an assistant that may not start one', async () => {
    writeAccessRules({
      ...defaultAccessRules,
      assistantRules: { ...defaultAccessRules.assistantRules, 'workspace.create': true, 'workspace.start': false }
    })
    const assistant = api.connect()
    expect(await api.ask(assistant, 'POST', '/container-workspaces', { templateId })).toMatchObject({
      status: 403,
      body: { error: { message: expect.stringContaining('(workspace.start)') } }
    })
    expect(api.changes).toEqual([])
  })

  it('lists a folder page by page, and not with the scope to read', async () => {
    const entry = (name: string) => ({ name, kind: 'file', bytes: 1, modifiedAt: null })
    api.answers[`GET ${path}/files`] = { entries: [entry('a.txt'), entry('b.txt')], truncated: false }
    const files = `${path}/files?path=Downloads&page=2&pageSize=1`
    expect((await send(reader(), 'GET', files)).status).toBe(403)
    expect(await send(user(), 'GET', files)).toMatchObject({ status: 200, body: { items: [entry('b.txt')], total: 2 } })
    expect((await send(user(), 'GET', `${path}/files?path=../etc`)).status).toBe(400)
  })

  it('keeps the saved files of a deleted container unless told otherwise', async () => {
    expect(await send(writer(), 'DELETE', path)).toMatchObject({ status: 202, body: { id: target.id } })
    expect((await send(writer(), 'DELETE', path, { deleteHome: true })).status).toBe(202)
    expect(api.changes.map(({ body }) => body)).toEqual([{ deleteHome: false }, { deleteHome: true }])
  })

  it('shows the names of the variables of a template and never their values', async () => {
    const { status, body } = await send(reader(), 'GET', `${templates}/${templateId}`)
    expect(status).toBe(200)
    expect(body).toMatchObject({ settings: { environment: [{ name: 'API_TOKEN' }, { name: 'THEME' }] } })
    expect(JSON.stringify(body)).not.toContain('nobody-else-sees')
  })

  it('changes only what is named of a template, with the saved values of its variables', async () => {
    const environment = [{ name: 'API_TOKEN' }, { name: 'MODE', value: 'kiosk' }]
    const change = { enabled: true, settings: { environment, network: { internet: false } } }
    expect((await send(writer(), 'PATCH', `${templates}/${templateId}`, change)).status).toBe(200)
    expect(api.changes).toEqual([
      {
        path: `PUT ${templates}/${templateId}`,
        body: {
          name: 'Kiosk',
          description: '',
          enabled: true,
          image: { source: 'catalogue', id: 'firefox' },
          home: 'kept',
          containersPerUser: 1,
          audience: 'everyone',
          groupIds: [],
          servers: null,
          settings: {
            ...settings,
            network: { ...settings.network, internet: false },
            environment: [
              { name: 'API_TOKEN', value: 'nobody-else-sees' },
              { name: 'MODE', value: 'kiosk' }
            ]
          }
        }
      }
    ])
    const unknown = { settings: { environment: [{ name: 'NEW' }] } }
    expect((await send(writer(), 'PATCH', `${templates}/${templateId}`, unknown)).status).toBe(400)
  })

  it('creates a template with what the editor starts with, and offers it to the named groups alone', async () => {
    const body = { name: 'Browser', image: { source: 'catalogue', id: 'firefox' }, groupIds: [defaultUserGroupId] }
    expect((await send(writer(), 'POST', templates, body)).status).toBe(201)
    expect(api.changes[0].body).toMatchObject({
      ...body,
      audience: 'groups',
      home: 'kept',
      settings: { memoryMb: 1024, cpus: 1, environment: [] }
    })
  })

  it('leaves templates and registries to administrators', async () => {
    const admin = { identity: api.identity, requestId: 'test' }
    const names = ['api-tokens:manage', 'container-workspaces:view', 'container-workspaces:change-idle-limit']
    const group = await userService.createGroup(
      { name: 'Scripts', description: '', quotas: {}, permissions: Object.fromEntries(names.map(key => [key, true])) },
      admin
    )
    const { id } = await userService.createUser(
      { username: 'user', password: 'original-password', groupIds: [group.id] },
      admin
    )
    const account = await userService.completeRequiredPasswordChange(id, 'original-password', 'replacement-password')
    const scopes: ApiTokenScope[] = ['container-workspaces:read', 'container-workspaces:write']
    const { credential } = issueApiToken(createTestSessionIdentity(account), { name: 'token', scopes, expiryDays: 7 })
    const requests: [string, string, unknown?][] = [
      ['GET', `${templates}/${templateId}`],
      ['POST', templates, { name: 'Browser', image: { source: 'catalogue', id: 'firefox' } }],
      ['PATCH', `${templates}/${templateId}`, { enabled: true }],
      ['DELETE', `${templates}/${templateId}`],
      ['GET', '/container-workspaces/registries'],
      ['POST', '/container-workspaces/registries', { url: 'https://example.com/registry.json' }],
      ['POST', '/container-workspaces/registries/one/refresh'],
      ['DELETE', '/container-workspaces/registries/one']
    ]
    expect((await send(credential, 'GET', path)).status).toBe(200)
    for (const [method, route, body] of requests)
      expect((await send(credential, method, route, body)).status, `${method} ${route}`).toBe(403)
    expect(api.changes).toEqual([])
  })
})
