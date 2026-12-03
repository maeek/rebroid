import { expect, it, vi } from 'vitest'
import * as lifecycle from '@/server/orchestrator/applications/actions/lifecycle/lifecycle-actions'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import * as webhookActions from '@/server/orchestrator/automations/webhook-actions'
import * as settings from '@/server/web-settings/store'
import { actionOk } from '@/shared/actions/action-result'
import { defaultWebSettingsResponse } from '@/shared/model/settings/orchestrator-ui-settings'
import { fullPermissions, unlimitedQuota } from '@/shared/permissions/permissions'
import { applicationOperations } from './applications'
import { integrationOperations } from './integrations'
import { publicApiDocument } from './openapi'
import { workflowOperations } from './workflows'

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

it('returns the revision alongside the declarations that classify public run inputs', async () => {
  const option = { id: 'workflow', name: 'Check', inputRevision: 7, inputs: [{ key: 'pin', type: 'secret' as const }] }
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
  const page = { items: [], total: 45, page: 2, pageSize: 20, facets: { tags: [], targetDeviceIds: [] } }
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

it.each([false, true])(
  'honors the configured profile removal policy (%s) on app deletion',
  async removeDataOnDelete => {
    vi.spyOn(settings, 'getWebSettings').mockResolvedValue({ ...defaultWebSettingsResponse, removeDataOnDelete })
    const ack = { id: 'app', deleted: false, cleanupQueued: true, removedData: removeDataOnDelete }
    const remove = vi.spyOn(lifecycle, 'requestApplicationDeletionAction').mockResolvedValue(actionOk(ack))
    const operation = applicationOperations.find(op => op.method === 'DELETE' && op.path === '/apps/{id}')!
    const context = contextFor(new URL('https://rebroid.example/api/public/v1/apps/app'), { id: ack.id })
    expect(await operation.execute(context, undefined)).toEqual(ack)
    expect(remove).toHaveBeenCalledWith(ack.id, removeDataOnDelete)
  }
)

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
  expect(add).toHaveBeenCalledWith(endpoint.id, { ...create, workflowRevision: 0 })
  await updateOperation.execute(context, { ...edit, workflowRevision: 7 })
  expect(update).toHaveBeenCalledWith(endpoint.id, 'listener', { ...edit, workflowRevision: 7 })
})
