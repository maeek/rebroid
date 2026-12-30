import { createHmac } from 'node:crypto'
import { runFailures, virtualMachineNotFound } from '@rebroid/core/automation/run-failures'
import { describe, expect, it, vi } from 'vitest'
import { getDatabase } from '@/server/persistence/database'
import { apiTokenScopes } from '@/shared/contracts/api-token'
import { unlimitedQuota } from '@/shared/permissions/permissions'
import {
  androidWorkflowId,
  features,
  machine,
  runId,
  target,
  usePublicMachineApi,
  workflowId
} from '@/test/public-machine-api'
import { publicApiDocument } from './openapi'
import { virtualMachineOperations } from './virtual-machines'
import { workflowOperations } from './workflows'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/server', async importOriginal => ({
  ...(await importOriginal<typeof import('next/server')>()),
  connection: vi.fn()
}))

const phone = '977a921e-afc2-42d2-b616-bdd688739212'
const runs = `/workflows/${workflowId}/runs`
const newSchedule = { name: 'Nightly', automationId: workflowId, triggerConfig: { cronExpression: '0 2 * * *' } }
const newListener = { workflowId, workflowRevision: 0, mappings: {} }

const refusal = (status: number, body: object) => Response.json(body, { status })

describe('workflows on virtual machines through the public API', () => {
  const api = usePublicMachineApi()
  const { send, tokenFor } = api
  const audited = (outcome: 'success' | 'failure') =>
    getDatabase()
      .prepare<[string], { details: string }>(
        "SELECT details_json AS details FROM audit_events WHERE action = 'api.request' AND outcome = ?"
      )
      .all(outcome)
      .map(row => JSON.parse(row.details) as object)

  it('starts a run on the machine and answers with a run to poll', async () => {
    const answer = await send(tokenFor(apiTokenScopes), 'POST', runs, {
      target: { ...target, uuid: target.uuid.toUpperCase() },
      inputRevision: 7
    })
    expect(answer).toMatchObject({ status: 202, location: `/api/public/v1/runs/${runId}`, body: { id: runId } })
    expect(api.changes).toEqual([
      {
        path: `POST /automations/${workflowId}/api-runs`,
        body: { inputRevision: 7, target, ownerUserId: 'admin', apiTokenId: expect.any(String) }
      }
    ])
    expect(audited('failure')).toEqual([])
    expect(audited('success')).toMatchObject([
      { targetKind: 'virtual-machine', targetHostId: target.hostId, targetDeviceId: target.uuid }
    ])
  })

  it('takes a device named in target as one named by its id, and keeps the digest of such a request', async () => {
    api.answers[`POST /automations/${androidWorkflowId}/api-runs`] = { id: runId }
    api.answers[`GET /devices/${phone}/viewer-runtime`] = {
      deviceId: phone,
      kind: 'managed',
      ownerUserId: 'admin',
      runtimeId: null
    }
    const credential = tokenFor(apiTokenScopes.filter(scope => !scope.startsWith('virtual-machines:')))
    const options = { inputs: { b: 'b', a: 'a' }, inputRevision: 7, startPolicy: 'start-if-needed' }
    const path = `/workflows/${androidWorkflowId}/runs`
    const headers = { 'idempotency-key': 'deploy-42' }
    expect((await send(credential, 'POST', path, { ...options, targetDeviceId: phone }, headers)).status).toBe(202)
    expect(
      (await send(credential, 'POST', path, { ...options, target: { kind: 'device', id: phone } }, headers)).status
    ).toBe(202)
    const [byId, byTarget] = api.changes.map(change => change.body)
    expect(byTarget).toEqual(byId)
    // Receipts that callers already have are found by this text. It must not change.
    const canonical = `["${androidWorkflowId}",{"targetDeviceId":"${phone}","startPolicy":"start-if-needed","inputRevision":7,"inputs":[["a","a"],["b","b"]]}]`
    expect(byId).toMatchObject({
      targetDeviceId: phone,
      requestDigest: createHmac('sha256', credential).update(canonical).digest('hex')
    })
  })

  it('schedules a workflow on the machine', async () => {
    const credential = tokenFor(apiTokenScopes)
    expect(await send(credential, 'POST', '/schedules', { ...newSchedule, target })).toMatchObject({
      status: 201,
      body: { target }
    })
    expect((await send(credential, 'PATCH', '/schedules/schedule', { target })).status).toBe(200)
    expect(api.changes).toMatchObject([
      { path: 'POST /automations/triggers', body: { target, automationId: workflowId } },
      { path: 'PATCH /automations/triggers/schedule', body: { target } }
    ])
  })

  const onMachine: [string, string, string, string, object][] = [
    ['a run', `POST /automations/${workflowId}/api-runs`, 'POST', runs, { target }],
    ['a new schedule', 'POST /automations/triggers', 'POST', '/schedules', { ...newSchedule, target }],
    [
      'another machine for a schedule',
      'PATCH /automations/triggers/schedule',
      'PATCH',
      '/schedules/schedule',
      { target }
    ],
    [
      'a new listener',
      'POST /workflow-webhooks/webhook/listeners',
      'POST',
      '/webhooks/webhook/listeners',
      { ...newListener, target }
    ],
    [
      'another machine for a listener',
      'PATCH /workflow-webhooks/webhook/listeners/listener',
      'PATCH',
      '/webhooks/webhook/listeners/listener',
      { revision: 1, workflowRevision: 0, target }
    ]
  ]

  it.each(onMachine)('gives one answer for %s on any machine that is not there for the account', async (...given) => {
    const [, upstream, method, path, body] = given
    const credential = tokenFor(apiTokenScopes)
    const answers = []
    for (const message of [virtualMachineNotFound, runFailures.virtualMachineLost, runFailures.hostRemoved]) {
      api.answers[upstream] = refusal(404, { code: 'not_found', message })
      const answer = await send(credential, method, path, body)
      delete answer.body.error?.requestId
      answers.push(JSON.stringify(answer))
    }
    const missing = { code: 'not_found', message: 'Virtual machine not found.' }
    expect(new Set(answers)).toEqual(
      new Set([JSON.stringify({ status: 404, location: null, body: { error: missing } })])
    )
  })

  it.each([
    ['a profile', { profileMode: 'persistent', profileName: 'work' }],
    ['the current profile', { useCurrentProfile: true }],
    ['an attachment', { attachmentId: phone }],
    ['a start policy', { startPolicy: 'start-if-needed' }]
  ])('refuses a machine with %s', async (_, options) => {
    expect(await send(tokenFor(apiTokenScopes), 'POST', runs, { target, ...options })).toMatchObject({
      status: 400,
      body: { error: { message: 'Virtual machines take no attachment, startup or profile options.' } }
    })
    expect(api.changes).toEqual([])
  })

  it('refuses such options in schedules and listeners too', async () => {
    const credential = tokenFor(apiTokenScopes)
    const startPolicy = 'start-if-needed'
    const triggerConfig = { ...newSchedule.triggerConfig, startPolicy }
    for (const [method, path, body] of [
      ['POST', '/schedules', { ...newSchedule, target, triggerConfig }],
      ['PATCH', '/schedules/schedule', { target, triggerConfig: { startPolicy } }],
      ['POST', '/webhooks/webhook/listeners', { ...newListener, target, startPolicy }],
      ['PATCH', '/webhooks/webhook/listeners/listener', { revision: 1, workflowRevision: 0, target, startPolicy }]
    ] as const)
      expect((await send(credential, method, path, body)).body.error?.message).toBe(
        'Virtual machines take no attachment, startup or profile options.'
      )
    expect(api.changes).toEqual([])
  })

  it('needs exactly one machine', async () => {
    const credential = tokenFor(apiTokenScopes)
    for (const body of [{}, { target, targetDeviceId: phone }]) {
      expect((await send(credential, 'POST', runs, body)).status).toBe(400)
      expect((await send(credential, 'POST', '/schedules', { ...newSchedule, ...body })).status).toBe(400)
    }
    expect((await send(credential, 'PATCH', '/schedules/schedule', { target, targetDeviceId: phone })).status).toBe(400)
    expect(api.changes).toEqual([])
  })

  it('refuses containers for every token before anything is read', async () => {
    const credential = tokenFor(apiTokenScopes)
    const container = { kind: 'container', name: 'web' }
    api.reads = []
    for (const [path, body] of [
      [runs, { target: container }],
      ['/schedules', { ...newSchedule, target: container }]
    ] as const)
      expect(await send(credential, 'POST', path, body)).toMatchObject({
        status: 403,
        body: { error: { message: 'The administrator does not let API tokens use Docker containers.' } }
      })
    expect(api.reads.filter(({ path }) => path.startsWith('GET /automations'))).toEqual([])
    expect(api.changes).toEqual([])
  })

  it('refuses a token without the scope before anything is read', async () => {
    const credential = tokenFor(['runs:start', 'workflows:write'])
    api.reads = []
    expect((await send(credential, 'POST', runs, { target })).status).toBe(403)
    expect((await send(credential, 'POST', '/schedules', { ...newSchedule, target })).status).toBe(403)
    expect(api.reads.filter(({ path }) => path.startsWith('GET /automations'))).toEqual([])
    expect(audited('failure')).toEqual([])
  })

  it('refuses a workflow for another type of machine', async () => {
    const answer = await send(tokenFor(apiTokenScopes), 'POST', `/workflows/${androidWorkflowId}/runs`, { target })
    expect(answer).toMatchObject({
      status: 400,
      body: { error: { message: 'This workflow is for Android and cannot run on a virtual machine.' } }
    })
    expect(api.changes).toEqual([])
  })

  it('keeps a refused request that names a machine in the audit log', async () => {
    api.answers[`POST /automations/${workflowId}/api-runs`] = refusal(409, {
      code: 'workflow_machine_busy',
      message: runFailures.virtualMachineBusy
    })
    const credential = tokenFor(apiTokenScopes)
    expect(await send(credential, 'POST', runs, { target })).toMatchObject({
      status: 409,
      body: { error: { message: 'Another workflow run is using this machine.' } }
    })
    await vi.waitFor(() =>
      expect(audited('failure')).toEqual([
        expect.objectContaining({
          operation: 'POST /workflows/{id}/runs',
          reason: 'Another workflow run is using this machine.',
          targetKind: 'virtual-machine',
          targetHostId: target.hostId,
          targetDeviceId: target.uuid
        })
      ])
    )
  })

  it('lists the machines of the account by name, page by page, also for an administrator', async () => {
    const credential = tokenFor(['virtual-machines:read'])
    api.answers['GET /virtual-machines/machines'] = {
      hosts: [
        {
          hostId: 'lab',
          name: 'Lab',
          kind: 'local',
          state: 'connected',
          available: true,
          stale: false,
          refreshedAt: null
        }
      ],
      machines: [
        { ...machine, name: 'web' },
        { ...machine, hostId: 'office', name: 'debian', note: 'private note' },
        { ...machine, displayName: 'debian' }
      ]
    }
    const item = (hostId: string, name: string, stale = false) => ({
      target: { ...target, hostId },
      name,
      state: 'running',
      hostName: hostId === 'lab' ? 'Lab' : hostId,
      stale
    })
    expect((await send(credential, 'GET', '/virtual-machines')).body).toEqual({
      items: [item('lab', 'debian'), item('office', 'debian', true), item('lab', 'web')],
      total: 3,
      page: 1,
      pageSize: 20
    })
    expect(api.reads).toContainEqual({ path: 'GET /virtual-machines/machines', scope: 'owner' })
    expect((await send(credential, 'GET', '/virtual-machines?page=2&pageSize=2')).body).toEqual({
      items: [item('lab', 'web')],
      total: 3,
      page: 2,
      pageSize: 2
    })
    expect((await send(credential, 'GET', '/virtual-machines?pageSize=101')).status).toBe(400)
  })

  it('lists nothing without the scope or while virtual machines are off', async () => {
    expect((await send(tokenFor(['virtual-machines:use']), 'GET', '/virtual-machines')).status).toBe(403)
    api.answers['GET /features'] = {
      ...features,
      features: features.features.filter(({ key }) => key !== 'feature.virtual-machines')
    }
    expect((await send(tokenFor(['virtual-machines:read']), 'GET', '/virtual-machines')).status).toBe(404)
    expect(api.reads.some(({ path }) => path.startsWith('GET /virtual-machines'))).toBe(false)
  })

  it('needs an account that may view virtual machines', async () => {
    const url = new URL('https://rebroid.test/api/public/v1/virtual-machines')
    const context = {
      actor: {
        ownerUserId: 'owner',
        tokenId: 'token',
        scopes: [...apiTokenScopes],
        isPlatformAdmin: false,
        permissions: { 'automations:run': true },
        quotas: unlimitedQuota
      },
      requestId: 'test',
      params: { id: workflowId },
      url,
      request: new Request(url)
    } as Parameters<(typeof virtualMachineOperations)[number]['execute']>[0]
    await expect(virtualMachineOperations[0].execute(context, undefined)).rejects.toMatchObject({ status: 403 })
    const start = workflowOperations.find(op => op.method === 'POST' && op.path === '/workflows/{id}/runs')!
    await expect(start.execute(context, { target })).rejects.toMatchObject({ status: 403 })
    expect(api.reads.filter(({ path }) => !path.startsWith('GET /features'))).toEqual([])
    expect(api.changes).toEqual([])
  })

  it('says in the reference which scope a virtual machine needs besides', () => {
    const { paths } = publicApiDocument()
    expect(paths['/api/public/v1/workflows/{id}/runs'].post).toMatchObject({
      description:
        'Required token scope: `runs:start`. With a virtual machine also `virtual-machines:use`, with a container workspace `container-workspaces:use`, and with another Docker container `containers:use`.',
      requestBody: {
        content: { 'application/json': { schema: { properties: { target: {}, targetDeviceId: {} } } } }
      }
    })
    expect(paths['/api/public/v1/virtual-machines'].get).toMatchObject({
      'x-required-scope': 'virtual-machines:read',
      description: expect.stringContaining('that Rebroid has not read since it started are missing')
    })
  })
})
