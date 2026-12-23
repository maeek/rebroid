import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { issueApiToken } from '@/server/auth/api-tokens'
import { clearFeatureManifest } from '@/server/orchestrator/settings/feature-manifest-cache'
import { resetDatabaseForTests } from '@/server/persistence/database'
import { apiTokenScopes, type ApiTokenScope } from '@/shared/contracts/api-token'
import { completeTestAdministratorSetup } from '@/test/test-administrator'
import { dispatchPublicRequest } from './dispatch'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/server', async importOriginal => ({
  ...(await importOriginal<typeof import('next/server')>()),
  connection: vi.fn()
}))

const workflowId = '24cf9868-73dd-470b-bcd3-7ccd0a4ad7a9'
const androidWorkflowId = '3e1f43c5-0f0c-4bb9-b0c2-6f2b4a1f2f10'
const target = { kind: 'virtual-machine', hostId: 'lab', uuid: 'a0000000-0000-4000-8000-000000000001' } as const

const definitionFor = (type: WorkflowMachineType) => ({
  metadata: { name: 'Nightly' },
  spec: {
    inputs: [{ key: 'machine', type, required: true }],
    steps: [{ id: 'start', uses: type === 'android' ? 'android.key' : 'machine.start', with: {} }]
  }
})
const workflowFor = (id: string, type: WorkflowMachineType) => ({
  id,
  ownerUserId: 'admin',
  name: 'Nightly',
  description: null,
  tags: [],
  definition: definitionFor(type),
  yaml: '',
  machineInputs: [{ key: 'machine', type }],
  lastRunAt: null,
  lastRunId: null,
  lastStatus: 'never_run',
  lastError: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z'
})
const schedule = {
  id: 'schedule',
  ownerUserId: 'admin',
  name: 'Nightly',
  description: null,
  automationId: workflowId,
  target,
  targetDeviceId: target.uuid,
  profileMode: null,
  profileName: null,
  enabled: true,
  tags: [],
  triggerType: 'schedule',
  triggerConfig: { cronExpression: '0 2 * * *' },
  lastRunAt: null,
  nextRunAt: null,
  lastStatus: 'never_run',
  lastError: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z'
}
const listener = {
  id: 'listener',
  revision: 1,
  configuredSecrets: [],
  workflowId,
  target,
  targetDeviceId: target.uuid,
  startPolicy: 'require-running',
  mappings: {}
}
const webhook = {
  id: 'webhook',
  name: 'Release',
  enabled: false,
  allowedMethods: ['POST'],
  expiresAt: null,
  affectedWorkflows: ['Nightly'],
  listeners: [listener]
}
const commands = [
  { uses: 'machine.start', needs: ['start'] },
  { uses: 'android.key', needs: ['android'] }
].map(command => ({
  ...command,
  label: '',
  description: '',
  requiredPermissions: ['automations:run'],
  administratorOnly: false,
  inputSchema: {},
  outputs: [],
  editor: {}
}))

const features = {
  revision: 1,
  features: (['feature.workflows', 'feature.virtual-machines', 'feature.docker'] as const).map(key => ({
    key,
    owner: 'automations',
    revision: 1,
    description: '',
    control: 'runtime',
    mutable: true,
    enabled: true,
    supported: true,
    support: { status: 'available', message: '' },
    effective: true,
    syncStatus: 'applied',
    syncErrorCode: null,
    disablePolicy: 'block_new',
    lifecycle: 'permanent',
    removalCondition: null,
    dependencies: [],
    conflicts: []
  }))
}
const machine = {
  hostId: target.hostId,
  uuid: target.uuid,
  name: 'debian',
  state: 'running',
  stateReason: 'booted',
  vcpus: null,
  memoryBytes: null,
  firmware: null,
  autostart: false,
  persistent: true,
  ownerUserId: 'admin',
  tags: [],
  note: '',
  displayName: null,
  icon: null,
  osIcon: null
}

const olderScopes = apiTokenScopes.filter(scope => !scope.startsWith('virtual-machines:'))

describe('the public API and virtual machines', () => {
  let directory: string
  let answers: Record<string, unknown>
  let changes: { path: string; body: unknown }[]
  let tokenFor: (scopes: readonly ApiTokenScope[]) => string

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'rebroid-public-vm-'))
    vi.stubEnv('WEB_DATABASE_PATH', join(directory, 'web.sqlite'))
    vi.stubEnv('INITIAL_ADMIN_PASSWORD', 'initial-admin-password')
    clearFeatureManifest()
    changes = []
    answers = {
      'GET /features': features,
      'GET /virtual-machines/machines': { hosts: [], machines: [machine] },
      'GET /automations/commands': commands,
      [`GET /automations/${workflowId}`]: workflowFor(workflowId, 'virtual-machine'),
      [`GET /automations/${androidWorkflowId}`]: workflowFor(androidWorkflowId, 'android'),
      [`DELETE /automations/${workflowId}`]: workflowFor(workflowId, 'virtual-machine'),
      [`PATCH /automations/${workflowId}`]: workflowFor(workflowId, 'virtual-machine'),
      'POST /automations': workflowFor(workflowId, 'virtual-machine'),
      'POST /automations/validate-yaml': {
        valid: true,
        definition: definitionFor('virtual-machine'),
        yaml: 'kind: Workflow',
        errors: []
      },
      'GET /automations/triggers/schedule': schedule,
      'PATCH /automations/triggers/schedule': schedule,
      'DELETE /automations/triggers/schedule': schedule,
      'POST /automations/triggers': schedule,
      'GET /workflow-webhooks/webhook': webhook,
      'PATCH /workflow-webhooks/webhook': webhook,
      'PATCH /workflow-webhooks/webhook/settings': webhook,
      'DELETE /workflow-webhooks/webhook': { id: 'webhook' },
      'POST /workflow-webhooks/webhook/rotate': { endpoint: webhook, capability: 'secret' },
      'POST /workflow-webhooks/webhook/listeners': webhook,
      'PATCH /workflow-webhooks/webhook/listeners/listener': webhook,
      'DELETE /workflow-webhooks/webhook/listeners/listener': webhook
    }
    vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
      const path = `${init.method ?? 'GET'} ${new URL(url).pathname.replace('/api/v1', '')}`
      if (!(path in answers)) return Response.json({ message: `No answer for ${path}.` }, { status: 500 })
      if (init.method && init.method !== 'GET' && !path.endsWith('/validate-yaml'))
        changes.push({ path, body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined })
      const answer = answers[path]
      return answer instanceof Response ? answer.clone() : Response.json(answer)
    })
    const { identity } = await completeTestAdministratorSetup()
    tokenFor = scopes => issueApiToken(identity, { name: 'token', scopes: [...scopes], expiryDays: 7 }).credential
  })

  afterEach(async () => {
    resetDatabaseForTests()
    clearFeatureManifest()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    await rm(directory, { force: true, recursive: true })
  })

  const send = async (credential: string, method: string, path: string, body?: unknown) => {
    const response = await dispatchPublicRequest(
      new Request('https://rebroid.test/api/public/v1' + path, {
        method,
        headers: { authorization: 'Bearer ' + credential, 'content-type': 'application/json' },
        ...(body !== undefined && { body: JSON.stringify(body) })
      }),
      path.split('?')[0].slice(1).split('/')
    )
    return { status: response.status, body: (await response.json()) as { error?: { message: string } } }
  }

  /** What only a token with `virtual-machines:use` may do. */
  const uses: [string, string, string, unknown?][] = [
    ['validate a workflow', 'POST', '/workflows/validate', { yaml: 'kind: Workflow' }],
    ['create a workflow', 'POST', '/workflows', { yaml: 'kind: Workflow' }],
    ['save a workflow', 'PATCH', `/workflows/${workflowId}`, { yaml: 'kind: Workflow' }],
    ['rename a schedule', 'PATCH', '/schedules/schedule', { name: 'Other' }],
    ['resume a schedule', 'PATCH', '/schedules/schedule', { enabled: true }],
    [
      'connect a webhook',
      'POST',
      '/webhooks/webhook/listeners',
      { workflowId, workflowRevision: 0, target, mappings: {} }
    ],
    [
      'give a listener another machine',
      'PATCH',
      '/webhooks/webhook/listeners/listener',
      { revision: 1, workflowRevision: 0, target }
    ],
    [
      'approve a listener',
      'PATCH',
      '/webhooks/webhook/listeners/listener',
      { revision: 1, workflowRevision: 0, mappings: {} }
    ],
    ['get a new URL for a webhook', 'POST', '/webhooks/webhook/rotate'],
    ['enable a webhook', 'PATCH', '/webhooks/webhook', { enabled: true }],
    [
      'save a shortcut',
      'POST',
      '/shortcuts',
      { name: 'Nightly', automationId: workflowId, presentation: 'stay-here', target }
    ],
    ['prolong a webhook', 'PATCH', '/webhooks/webhook/settings', { expiresAt: null }]
  ]

  it.each(uses)('refuses an older token to %s, however broad it is', async (_, method, path, body) => {
    const refused = await send(tokenFor(olderScopes), method, path, body)
    expect(refused).toMatchObject({
      status: 403,
      body: { error: { message: 'This token needs the scope virtual-machines:use.' } }
    })
    expect(changes).toEqual([])
    expect((await send(tokenFor([...olderScopes, 'virtual-machines:use']), method, path, body)).status).toBeLessThan(
      300
    )
  })

  it('lets an older token stop and remove what is there', async () => {
    const credential = tokenFor(olderScopes)
    expect((await send(credential, 'PATCH', '/schedules/schedule', { enabled: false })).status).toBe(200)
    expect((await send(credential, 'DELETE', '/schedules/schedule')).status).toBe(200)
    expect((await send(credential, 'DELETE', `/workflows/${workflowId}`)).status).toBe(200)
    expect((await send(credential, 'PATCH', '/webhooks/webhook', { enabled: false })).status).toBe(200)
    expect((await send(credential, 'DELETE', '/webhooks/webhook/listeners/listener')).status).toBe(200)
    expect((await send(credential, 'DELETE', '/webhooks/webhook')).status).toBe(200)
    answers['POST /automations/validate-yaml'] = {
      valid: true,
      definition: definitionFor('android'),
      yaml: 'kind: Workflow',
      errors: []
    }
    expect((await send(credential, 'PATCH', `/workflows/${workflowId}`, { yaml: 'kind: Workflow' })).status).toBe(200)
    expect(changes).toHaveLength(7)
  })

  it('leaves the webhooks of an older token on devices as they were', async () => {
    const credential = tokenFor(olderScopes)
    const phone = { ...listener, target: { kind: 'device', id: 'phone' }, targetDeviceId: 'phone' }
    answers['GET /workflow-webhooks/webhook'] = { ...webhook, listeners: [phone] }
    const approve = { revision: 1, workflowRevision: 0, mappings: {} }
    expect((await send(credential, 'POST', '/webhooks/webhook/rotate')).status).toBe(200)
    expect((await send(credential, 'PATCH', '/webhooks/webhook', { enabled: true })).status).toBe(200)
    expect((await send(credential, 'PATCH', '/webhooks/webhook/listeners/listener', approve)).status).toBe(200)
    // Naming a virtual machine for it is a new choice.
    expect(
      (await send(credential, 'PATCH', '/webhooks/webhook/listeners/listener', { ...approve, target })).status
    ).toBe(403)
    expect(changes).toHaveLength(3)
  })

  it('leaves the shortcuts out that a token cannot use, and lets an older one remove them', async () => {
    const full = tokenFor(apiTokenScopes)
    const settings = { name: 'Nightly', automationId: workflowId, presentation: 'stay-here', target }
    const saved = await send(full, 'POST', '/shortcuts', settings)
    const { id, revision } = saved.body as unknown as { id: string; revision: number }
    expect(saved).toMatchObject({ status: 201, body: { target, targetName: 'debian' } })
    expect(await send(full, 'GET', '/shortcuts')).toMatchObject({ status: 200, body: [{ id, target }] })

    const older = tokenFor(olderScopes)
    expect(await send(older, 'GET', '/shortcuts')).toEqual({ status: 200, body: [] })
    const onPhone = { ...settings, target: { kind: 'external', targetDeviceId: 'phone' } }
    expect(await send(older, 'PATCH', `/shortcuts/${id}`, { revision, settings: onPhone })).toMatchObject({
      status: 403,
      body: { error: { message: 'This token needs the scope virtual-machines:use.' } }
    })
    expect((await send(older, 'DELETE', `/shortcuts/${id}`, { revision })).status).toBe(200)

    const onContainer = { ...settings, target: { kind: 'container', name: 'web' } }
    expect(await send(full, 'POST', '/shortcuts', onContainer)).toMatchObject({
      status: 403,
      body: { error: { message: 'The API cannot change or run workflows for Docker containers.' } }
    })
  })

  it('refuses a webhook on a container before the orchestrator is asked', async () => {
    const container = { kind: 'container', name: 'web' }
    const refused = {
      status: 400,
      body: { error: { message: 'Webhooks cannot start workflows for Docker containers.' } }
    }
    const credential = tokenFor(apiTokenScopes)
    const add = { workflowId, workflowRevision: 0, target: container, mappings: {} }
    expect(await send(credential, 'POST', '/webhooks/webhook/listeners', add)).toMatchObject(refused)
    const edit = { revision: 1, workflowRevision: 0, target: container }
    expect(await send(credential, 'PATCH', '/webhooks/webhook/listeners/listener', edit)).toMatchObject(refused)
    expect(changes).toEqual([])
  })

  it('needs the scope of the operation besides', async () => {
    const credential = tokenFor(['virtual-machines:use', 'virtual-machines:read'])
    for (const [, method, path, body] of uses) expect((await send(credential, method, path, body)).status).toBe(403)
    expect(changes).toEqual([])
  })
})
