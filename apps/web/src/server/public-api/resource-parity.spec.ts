import { expect, it, vi } from 'vitest'
import * as lifecycle from '@/server/orchestrator/applications/actions/lifecycle/lifecycle-actions'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import * as webhookActions from '@/server/orchestrator/automations/webhook-actions'
import { actionOk } from '@/shared/actions/action-result'
import { fullPermissions, unlimitedQuota } from '@/shared/permissions/permissions'
import { applicationOperations } from './applications'
import { integrationOperations } from './integrations'
import { publicApiDocument } from './openapi'
import { workflowOperations } from './workflows'
import type { AutomationTrigger } from '@/shared/contracts/automation'

const contextFor = (url: URL, params: Record<string, string> = {}) => ({
  actor: {
    ownerUserId: 'owner',
    tokenId: 'token',
    scopes: [],
    isPlatformAdmin: false,
    permissions: fullPermissions,
    quotas: unlimitedQuota
  },
  requestId: 'test',
  params,
  url,
  request: new Request(url)
})

it('returns the machine type and the revision alongside the text and secret inputs of a workflow', async () => {
  const option = {
    id: 'workflow',
    name: 'Check',
    machineInputs: [{ key: 'machine', type: 'android' as const }],
    inputRevision: 7,
    inputs: [{ key: 'pin', type: 'secret' as const }]
  }
  vi.spyOn(orchestratorAutomationsClient, 'listRunnableOptions').mockResolvedValue([option])
  const operation = workflowOperations.find(op => op.method === 'GET' && op.path === '/workflows')!
  expect(
    await operation.execute(contextFor(new URL('https://rebroid.example/api/public/v1/workflows')), undefined)
  ).toEqual([option])
})

it('forwards schedule pagination for the authenticated owner and bounds the requested page size', async () => {
  expect(publicApiDocument().paths['/api/public/v1/schedules'].get).toMatchObject({
    parameters: [
      { name: 'page', in: 'query', required: false, schema: { type: 'integer' } },
      { name: 'pageSize', in: 'query', required: false, schema: { type: 'integer', maximum: 100 } }
    ]
  })
  const page = {
    items: [],
    total: 45,
    page: 2,
    pageSize: 20,
    facets: { tags: [], targetDeviceIds: [] }
  }
  const list = vi.spyOn(orchestratorAutomationsClient, 'listTriggersGrid').mockResolvedValue(page)
  const operation = workflowOperations.find(op => op.method === 'GET' && op.path === '/schedules')!
  const url = new URL('https://rebroid.example/api/public/v1/schedules?page=2&pageSize=20&ownerUserId=other')
  const context = contextFor(url)
  expect(await operation.execute(context, undefined)).toEqual({ items: [], total: 45, page: 2, pageSize: 20 })
  expect(list).toHaveBeenCalledWith('owner', { page: 2, pageSize: 20 })
  url.searchParams.set('pageSize', '101')
  await expect(operation.execute(context, undefined)).rejects.toThrow('Invalid schedule pagination.')
  expect(list).toHaveBeenCalledTimes(1)
})

it('names the machine of a schedule with its kind, and the host of a virtual machine', async () => {
  const target = { kind: 'virtual-machine' as const, hostId: 'lab', uuid: '7f0c6d4e-2f3b-4c1d-9a5e-0b1c2d3e4f50' }
  const schedule = {
    id: 'schedule',
    name: 'Nightly restart',
    automationId: 'workflow',
    target,
    targetDeviceId: target.uuid,
    enabled: true,
    triggerConfig: { cronExpression: '0 3 * * *' },
    profileName: null,
    profileMode: null,
    nextRunAt: null,
    lastRunAt: null
  }
  vi.spyOn(orchestratorAutomationsClient, 'getTrigger').mockResolvedValue(schedule as unknown as AutomationTrigger)
  const read = workflowOperations.find(op => op.method === 'GET' && op.path === '/schedules/{id}')!
  const context = contextFor(new URL('https://rebroid.example/api/public/v1/schedules/schedule'), { id: 'schedule' })
  expect(await read.execute(context, undefined)).toEqual(schedule)
})

it('leaves the profile removal policy to the deletion action', async () => {
  const ack = { id: 'app', deleted: false, cleanupQueued: true, removedData: true }
  const remove = vi.spyOn(lifecycle, 'requestApplicationDeletionAction').mockResolvedValue(actionOk(ack))
  const operation = applicationOperations.find(op => op.method === 'DELETE' && op.path === '/apps/{id}')!
  const context = contextFor(new URL('https://rebroid.example/api/public/v1/apps/app'), { id: ack.id })
  expect(await operation.execute(context, undefined)).toEqual(ack)
  expect(remove).toHaveBeenCalledWith(ack.id)
})

it('answers with a webhook as the orchestrator describes it', async () => {
  const { needsReview, ...saved } = {
    id: 'listener',
    revision: 1,
    needsReview: true,
    configuredSecrets: ['pin'],
    workflowId: '24cf9868-73dd-470b-bcd3-7ccd0a4ad7a9',
    targetDeviceId: '56c35676-83f8-4423-aebe-deba916fe9cc',
    target: { kind: 'device' as const, id: '56c35676-83f8-4423-aebe-deba916fe9cc' },
    startPolicy: 'require-running' as const,
    mappings: {}
  }
  const webhook = {
    id: 'endpoint',
    name: 'Release',
    allowedMethods: ['POST' as const],
    expiresAt: null,
    enabled: true
  }
  const full = { ...webhook, affectedWorkflows: ['Release'], listeners: [{ ...saved, needsReview }] }
  vi.spyOn(webhookActions, 'listWebhooksAction').mockResolvedValue(actionOk([full]))
  vi.spyOn(webhookActions, 'rotateWebhookAction').mockResolvedValue(actionOk({ endpoint: full, capability: 'secret' }))
  const answer = { ...webhook, listeners: [{ ...saved, needsReview }] }
  const context = contextFor(new URL('https://rebroid.example'), { id: 'endpoint' })
  const operation = (method: string, path: string) =>
    integrationOperations.find(op => op.method === method && op.path === path)!
  expect(await operation('GET', '/webhooks').execute(context, undefined)).toEqual([answer])
  expect(await operation('POST', '/webhooks/{id}/rotate').execute(context, undefined)).toEqual({
    endpoint: answer,
    capability: 'secret'
  })
})

it('requires and forwards the reviewed workflow revision on public listener writes', async () => {
  const endpoint = {
    id: 'endpoint',
    name: 'Webhook',
    allowedMethods: ['POST' as const],
    expiresAt: null,
    enabled: true,
    listeners: []
  }
  const response = actionOk(endpoint)
  const add = vi.spyOn(webhookActions, 'addWebhookListenerAction').mockResolvedValue(response)
  const update = vi.spyOn(webhookActions, 'updateWebhookListenerAction').mockResolvedValue(response)
  const addOperation = integrationOperations.find(op => op.method === 'POST' && op.path.endsWith('/listeners'))!
  const updateOperation = integrationOperations.find(
    op => op.method === 'PATCH' && op.path.endsWith('/listeners/{listenerId}')
  )!
  const context = contextFor(new URL('https://rebroid.example'), { id: endpoint.id, listenerId: 'listener' })
  const create = {
    workflowId: '24cf9868-73dd-470b-bcd3-7ccd0a4ad7a9',
    targetDeviceId: '56c35676-83f8-4423-aebe-deba916fe9cc',
    startPolicy: 'require-running',
    mappings: {}
  }
  const edit = { revision: 1, mappings: {} }
  await expect(addOperation.execute(context, create)).rejects.toMatchObject({ status: 400 })
  await expect(updateOperation.execute(context, edit)).rejects.toMatchObject({ status: 400 })
  expect(add).not.toHaveBeenCalled()
  expect(update).not.toHaveBeenCalled()
  await addOperation.execute(context, { ...create, workflowRevision: 0 })
  expect(add).toHaveBeenCalledWith({ id: endpoint.id, listener: { ...create, workflowRevision: 0 } })
  await updateOperation.execute(context, { ...edit, workflowRevision: 7 })
  expect(update).toHaveBeenCalledWith({
    id: endpoint.id,
    listenerId: 'listener',
    listener: { ...edit, workflowRevision: 7 }
  })
  // One machine, in one way.
  const target = { kind: 'virtual-machine', hostId: 'lab', uuid: '7f0c6d4e-2f3b-4c1d-9a5e-0b1c2d3e4f50' }
  const both = { targetDeviceId: create.targetDeviceId, target, workflowRevision: 7 }
  await expect(addOperation.execute(context, { ...create, ...both })).rejects.toMatchObject({ status: 400 })
  await expect(updateOperation.execute(context, { ...edit, ...both })).rejects.toMatchObject({ status: 400 })
  await updateOperation.execute(context, { ...edit, target, workflowRevision: 7 })
  expect(update).toHaveBeenLastCalledWith({
    id: endpoint.id,
    listenerId: 'listener',
    listener: { ...edit, target, workflowRevision: 7 }
  })
})
