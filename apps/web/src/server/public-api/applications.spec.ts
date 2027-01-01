import { beforeEach, describe, expect, it, vi } from 'vitest'
import { authenticateApiToken } from '@/server/auth/api-tokens'
import { withOperationActor } from '@/server/auth/operation-actor'
import { listMachines } from '@/server/mcp/machines'
import { writeAccessRules } from '@/server/persistence/access-rules-repository'
import { defaultAccessRules } from '@/shared/model/settings/access-rules'
import { applicationPreview } from '@/shared/testing/application-preview'
import { previewFeature } from '@/shared/testing/preview-features'
import { features, machine, runId, usePublicMachineApi, workflowId } from '@/test/public-machine-api'
import type { ApiTokenScope } from '@/shared/contracts/api-token'
import type { AssistantRuleId } from '@/shared/model/settings/assistant-rules'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), revalidateTag: vi.fn() }))
vi.mock('next/server', async original => ({ ...(await original<object>()), connection: vi.fn() }))

const id = '977a921e-afc2-42d2-b616-bdd688739212'
const device = { ...applicationPreview, id, ownerUserId: 'admin' }
const acknowledged = (status: string, lifecycleStage: string) => ({
  id,
  name: device.name,
  status,
  lifecycleStage,
  message: null
})

describe('Android devices through the public API', () => {
  const api = usePublicMachineApi()
  const write: ApiTokenScope[] = ['apps:read', 'apps:write']

  beforeEach(() => {
    api.answers['GET /features'] = {
      ...features,
      features: [...features.features, previewFeature('feature.android', 'automations')]
    }
    api.answers[`GET /devices/${id}`] = device
    api.answers[`GET /devices/${id}/viewer-runtime`] = {
      deviceId: id,
      kind: 'managed',
      ownerUserId: 'admin',
      runtimeId: null
    }
    api.answers[`POST /devices/${id}/lifecycle/stop`] = acknowledged('running', 'stopping')
    api.answers[`POST /devices/${id}/lifecycle/start`] = acknowledged('provisioning', 'queued')
  })

  it('restarts with a stop that knows of the start, and starts only what stopped', async () => {
    const restart = () => api.send(api.tokenFor(write), 'POST', `/apps/${id}/restart`)
    expect(await restart()).toMatchObject({ status: 202, body: { status: 'provisioning' } })
    expect(api.changes.map(({ path }) => path.split('/').at(-1))).toEqual(['stop', 'start'])
    expect(api.changes[0].body).toEqual({ restart: true })

    api.changes = []
    api.answers[`GET /devices/${id}`] = {
      ...device,
      status: { ...device.status, currentStatus: 'error', lifecycleStage: 'error', message: 'It hangs.' }
    }
    expect(await restart()).toMatchObject({ status: 409, body: { error: { message: 'It hangs.' } } })
    expect(api.changes).toHaveLength(1)
  })

  it('reads the log and a page of the files, and changes files only with the scope for it', async () => {
    const older = api.tokenFor(write)
    const user = api.tokenFor([...write, 'apps:files'])
    api.answers[`GET /devices/${id}/runtime/logs/adb`] = {
      source: 'adb',
      collectedAt: '2026-01-01T00:00:00.000Z',
      output: 'boot completed'
    }
    // Tokens that could change devices were given before there was a log or a file to read.
    expect((await api.send(older, 'GET', `/apps/${id}/log`)).status).toBe(403)
    expect(await api.send(user, 'GET', `/apps/${id}/log`)).toMatchObject({
      status: 200,
      body: { output: 'boot completed' }
    })
    expect((await api.send(user, 'GET', `/apps/${id}/log?lines=5000`)).status).toBe(400)

    api.answers[`GET /devices/${id}/runtime/data-files`] = ['a', 'b', 'c'].map(name => ({
      name,
      path: `/data/media/0/${name}`,
      type: 'file',
      sizeBytes: 1,
      itemCount: null,
      modifiedAt: null
    }))
    expect(await api.send(user, 'GET', `/apps/${id}/files?page=2&pageSize=2`)).toMatchObject({
      status: 200,
      body: { total: 3, items: [{ name: 'c' }] }
    })
    expect((await api.send(user, 'GET', `/apps/${id}/files?path=/data/../etc`)).status).toBe(400)
    const body = { path: '/data/media/0/a' }
    for (const [method, path] of [
      ['DELETE', 'files'],
      ['POST', 'file-download-addresses']
    ] as const)
      expect((await api.send(older, method, `/apps/${id}/${path}`, body)).status).toBe(403)
    expect(api.changes).toEqual([])
  })

  it('finds lines of the log by their text and level, and answers with the newest', async () => {
    const line = (level: string, text: string) => `01-01 12:00:00.000  1234  1250 ${level} App: ${text}`
    const lines = [line('E', 'no network'), line('I', 'network is back'), line('W', 'slow network'), line('E', 'crash')]
    api.answers[`GET /devices/${id}/runtime/logs/adb`] = {
      source: 'adb',
      collectedAt: '2026-01-01T00:00:00.000Z',
      output: `${lines.join('\n')}\n`
    }
    const user = api.tokenFor([...write, 'apps:files'])
    const log = async (query: string) => (await api.send(user, 'GET', `/apps/${id}/log?${query}`)).body
    expect(await log('search=Network&level=warning')).toMatchObject({ output: `${lines[0]}\n${lines[2]}` })
    expect(await log('level=error&lines=1')).toMatchObject({ output: lines[3] })
    expect(await log('source=container&level=error')).toMatchObject({ error: { code: 'validation' } })
  })

  it('creates a device for an assistant only if it may start one, and with a network policy only if it may set one', async () => {
    const assistant = api.tokenFor([...write, 'machines:control'])
    const refusal = async (off: AssistantRuleId, path: string, body?: object) => {
      writeAccessRules({
        ...defaultAccessRules,
        assistantRules: { ...defaultAccessRules.assistantRules, [off]: false }
      })
      return JSON.stringify((await api.send(assistant, 'POST', path, body)).body)
    }
    expect(await refusal('android.power', '/apps', { name: 'Worker' })).toContain('(android.power)')
    expect(await refusal('android.power', `/apps/${id}/clone`)).toContain('(android.power)')
    expect(await refusal('android.power', `/apps/${id}/recreate`)).toContain('(android.power)')
    const open = { name: 'Worker', networkPolicyEnabled: false }
    expect(await refusal('android.network', '/apps', open)).toContain('(android.network)')
    expect(await refusal('android.network', '/apps', { name: 'Worker' })).not.toContain('(android.network)')
  })

  it('lets a phone connect without a person only for a token that controls machines', async () => {
    const path = `/devices/${id}/operations`
    const send = (body: object, ...more: ApiTokenScope[]) =>
      api.send(api.tokenFor(['devices:write', ...more]), 'POST', path, body)
    const attachmentId = '0b8f7b1e-6d2c-4c1a-8f8e-2f1d3a4b5c6d'
    const scope = { body: { error: { message: 'This token also needs the scope machines:control.' } } }
    expect(await send({ action: 'remember', attachmentId })).toMatchObject(scope)
    expect(await send({ action: 'unattended-connect', enabled: true })).toMatchObject(scope)
    expect(await send({ action: 'unattended-connect', enabled: false })).not.toMatchObject(scope)
    expect(await send({ action: 'remember', attachmentId }, 'machines:control')).not.toMatchObject(scope)
  })

  it('enters the code of a phone as the proof of the console', async () => {
    const attemptId = '0b8f7b1e-6d2c-4c1a-8f8e-2f1d3a4b5c6d'
    api.answers[`POST /devices/external/${id}/verify`] = {
      kind: 'external',
      id,
      name: 'Pixel',
      ownerUserId: 'admin',
      transport: 'tcp',
      connection: { state: 'ready', failure: null, attemptId, attachmentId: attemptId, observedAt: null },
      createdAt: '2026-01-01T00:00:00.000Z',
      remembered: false,
      rememberedUntil: null,
      unattendedConnect: false
    }
    const sent = await api.send(api.tokenFor(['devices:write']), 'POST', `/devices/${id}/operations`, {
      action: 'enter-code',
      attemptId,
      code: '012345'
    })
    expect(sent).toMatchObject({ status: 200, body: { connection: { state: 'ready' }, remembered: false } })
    expect(api.changes[0].body).toEqual({ attemptId, proof: 'phone_code', code: '012345' })
  })

  it('tells an assistant what its machines are and what keeps them busy', async () => {
    api.answers['GET /devices/gallery'] = [
      {
        id,
        kind: 'managed',
        operations: device.operations,
        name: 'Worker',
        ownerUserId: 'admin',
        status: 'running',
        lifecycleStage: 'running',
        containerImage: 'redroid/redroid:15.0.0-latest',
        displaySize: { width: 1080, height: 1920 },
        apkPackageName: 'org.notes',
        apkLabel: 'Notes',
        updatedAt: '2026-01-01T00:00:00.000Z'
      }
    ]
    api.answers['GET /automations/runs/busy-machines'] = [
      {
        targetKind: 'virtual-machine',
        targetDeviceId: machine.uuid,
        targetHostId: machine.hostId,
        run: { id: runId, automationId: workflowId, workflowName: 'Nightly', driver: 'workflow' }
      }
    ]
    const credential = api.tokenFor(['machines:control', 'virtual-machines:use'])
    const request = new Request('https://rebroid.test/api/mcp', { headers: { authorization: `Bearer ${credential}` } })
    const actor = authenticateApiToken(request, 'machines:control')
    const { content } = await withOperationActor(actor, () =>
      listMachines.run({ detail: 'short' }, { actor, credential, signal: request.signal, about: () => undefined })
    )
    const answer = content[0].type === 'text' ? content[0].text : ''
    expect(answer).toMatch(/Worker .*device .*running .*Notes \(org\.notes\)/)
    expect(answer).toMatch(/debian .*Nightly/)
  })
})
