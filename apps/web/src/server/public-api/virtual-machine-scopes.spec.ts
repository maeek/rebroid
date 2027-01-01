import { describe, expect, it, vi } from 'vitest'
import { writeAccessRules } from '@/server/persistence/access-rules-repository'
import { apiTokenScopes } from '@/shared/contracts/api-token'
import { defaultAccessRules } from '@/shared/model/settings/access-rules'
import { assistantRuleIds, type AssistantRuleId } from '@/shared/model/settings/assistant-rules'
import {
  androidWorkflowId,
  definitionFor,
  listener,
  target,
  usePublicMachineApi,
  webhook,
  workflowId
} from '@/test/public-machine-api'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/server', async importOriginal => ({
  ...(await importOriginal<typeof import('next/server')>()),
  connection: vi.fn()
}))

const olderScopes = apiTokenScopes.filter(scope => !scope.startsWith('virtual-machines:'))

describe('the public API and virtual machines', () => {
  const api = usePublicMachineApi()
  const { send, tokenFor } = api

  /** What only a token with `virtual-machines:use` may do. */
  const uses: [string, string, string, unknown?][] = [
    ['validate a workflow', 'POST', '/workflows/validate', { yaml: 'kind: Workflow' }],
    ['create a workflow', 'POST', '/workflows', { yaml: 'kind: Workflow' }],
    ['save a workflow', 'PATCH', `/workflows/${workflowId}`, { yaml: 'kind: Workflow' }],
    ['start a run', 'POST', `/workflows/${workflowId}/runs`, { target }],
    [
      'schedule a workflow',
      'POST',
      '/schedules',
      { name: 'Nightly', automationId: workflowId, target, triggerConfig: { cronExpression: '0 2 * * *' } }
    ],
    ['give a schedule another machine', 'PATCH', '/schedules/schedule', { target }],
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
    expect(api.changes).toEqual([])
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
    api.answers['POST /automations/validate-yaml'] = {
      valid: true,
      definition: definitionFor('android'),
      yaml: 'kind: Workflow',
      errors: []
    }
    expect((await send(credential, 'PATCH', `/workflows/${workflowId}`, { yaml: 'kind: Workflow' })).status).toBe(200)
    expect(api.changes).toHaveLength(7)
  })

  it('opens no webhook for an assistant whose workflow has a step that is blocked, and still closes it', async () => {
    const block = (isBlocked: (rule: AssistantRuleId) => boolean) =>
      writeAccessRules({
        ...defaultAccessRules,
        assistantRules: {
          ...defaultAccessRules.assistantRules,
          ...Object.fromEntries(assistantRuleIds.filter(isBlocked).map(rule => [rule, false]))
        }
      })
    const opens = uses.filter(([, method, path]) => path.startsWith('/webhooks') && !path.endsWith('/listeners'))
    expect(opens).toHaveLength(5)
    const assistant = tokenFor(apiTokenScopes)
    const script = tokenFor(apiTokenScopes.filter(scope => scope !== 'machines:control'))
    block(rule => rule === 'vm.start')
    for (const [name, method, path, body] of opens)
      expect(await send(assistant, method, path, body), name).toMatchObject({
        status: 403,
        body: { error: { message: expect.stringContaining('(vm.start)') } }
      })
    expect(api.changes).toEqual([])
    for (const [name, method, path, body] of opens)
      expect((await send(script, method, path, body)).status, name).toBe(200)

    api.changes = []
    block(rule => rule !== 'workflow.read' && rule !== 'workflow.triggers')
    expect((await send(assistant, 'PATCH', '/webhooks/webhook', { enabled: false })).status).toBe(200)
    expect((await send(assistant, 'DELETE', '/webhooks/webhook/listeners/listener')).status).toBe(200)
    expect((await send(assistant, 'DELETE', '/webhooks/webhook')).status).toBe(200)
    expect(api.changes).toHaveLength(3)
  })

  it('leaves the webhooks of an older token on devices as they were', async () => {
    const credential = tokenFor(olderScopes)
    const phone = { ...listener, target: { kind: 'device', id: 'phone' }, targetDeviceId: 'phone' }
    api.answers['GET /workflow-webhooks/webhook'] = { ...webhook, listeners: [phone] }
    const approve = { revision: 1, workflowRevision: 0, mappings: {} }
    expect((await send(credential, 'POST', '/webhooks/webhook/rotate')).status).toBe(200)
    expect((await send(credential, 'PATCH', '/webhooks/webhook', { enabled: true })).status).toBe(200)
    expect((await send(credential, 'PATCH', '/webhooks/webhook/listeners/listener', approve)).status).toBe(200)
    // Naming a virtual machine for it is a new choice.
    expect(
      (await send(credential, 'PATCH', '/webhooks/webhook/listeners/listener', { ...approve, target })).status
    ).toBe(403)
    expect(api.changes).toHaveLength(3)
  })

  it('leaves the shortcuts out that a token cannot use, and lets an older one remove them', async () => {
    const full = tokenFor(apiTokenScopes)
    const settings = { name: 'Nightly', automationId: workflowId, presentation: 'stay-here', target }
    const saved = await send(full, 'POST', '/shortcuts', settings)
    const { id, revision } = saved.body as unknown as { id: string; revision: number }
    expect(saved).toMatchObject({ status: 201, body: { target, targetName: 'debian' } })
    expect(await send(full, 'GET', '/shortcuts')).toMatchObject({ status: 200, body: [{ id, target }] })

    const older = tokenFor(olderScopes)
    expect(await send(older, 'GET', '/shortcuts')).toMatchObject({ status: 200, body: [] })
    const onPhone = { ...settings, target: { kind: 'external', targetDeviceId: 'phone' } }
    expect(await send(older, 'PATCH', `/shortcuts/${id}`, { revision, settings: onPhone })).toMatchObject({
      status: 403,
      body: { error: { message: 'This token needs the scope virtual-machines:use.' } }
    })
    expect((await send(older, 'DELETE', `/shortcuts/${id}`, { revision })).status).toBe(200)

    const onContainer = { ...settings, target: { kind: 'container', name: 'web' } }
    const script = tokenFor(apiTokenScopes.filter(scope => scope !== 'machines:control'))
    expect(await send(script, 'POST', '/shortcuts', onContainer)).toMatchObject({
      status: 403,
      body: { error: { message: 'The administrator does not let API tokens use Docker containers.' } }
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
    expect(api.changes).toEqual([])
  })

  it('needs the scope of the operation besides', async () => {
    const credential = tokenFor(['virtual-machines:use', 'virtual-machines:read'])
    for (const [, method, path, body] of uses) expect((await send(credential, method, path, body)).status).toBe(403)
    expect(api.changes).toEqual([])
  })
})
