import { orchestratorSecretHeader, requestSourceHeader, requestSources } from '@rebroid/core/access/headers'
import { actLineSchema, type ActRequest } from '@rebroid/core/automation/management/act-contract'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { userService } from '@/server/auth/user'
import { changeAccessRules } from '@/server/persistence/access-rules-repository'
import { listAuditEvents } from '@/server/persistence/audit-repository'
import { administratorsGroupId, defaultUserGroupId } from '@/shared/permissions/effective-access'
import { previewFeature } from '@/shared/testing/preview-features'
import { features, usePublicMachineApi } from '@/test/public-machine-api'
import { POST } from './route'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/server', async importOriginal => ({
  ...(await importOriginal<typeof import('next/server')>()),
  connection: vi.fn()
}))

const secret = 'internal-secret'
const workspaceId = '7f0c9a52-8f0e-4b8c-9a3e-0d8f8f6f0c01'
const machine = { kind: 'container-workspace', id: workspaceId }
const workspace = {
  id: workspaceId,
  name: 'Browser',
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
}
const path = `/container-workspaces/${workspaceId}`

describe('management steps of a workflow', () => {
  const api = usePublicMachineApi()

  const step = (
    uses: string,
    given: Record<string, unknown> = {},
    origin: ActRequest['origin'] = { trigger: 'manual' },
    ownerUserId = 'admin'
  ) =>
    ({
      ownerUserId,
      origin,
      run: { id: 'run', workflowId: 'workflow', workflowName: 'Nightly', stepId: 'step' },
      uses,
      with: given
    }) satisfies ActRequest

  const act = async (request: ActRequest) => {
    const response = await POST(
      new Request('http://web/api/internal/automations/act', {
        method: 'POST',
        headers: { [orchestratorSecretHeader]: secret, 'content-type': 'application/json' },
        body: JSON.stringify(request)
      })
    )
    const lines = (await response.text()).trim().split('\n')
    return actLineSchema.parse(JSON.parse(lines.at(-1) ?? ''))
  }

  const makeUser = (username: string, groupIds: string[]) =>
    userService.createUser(
      { username, name: username, password: 'a-long-enough-password', groupIds },
      { identity: api.identity, requestId: 'test' }
    )

  beforeEach(() => {
    vi.stubEnv('ORCHESTRATOR_SHARED_SECRET', secret)
    api.answers['GET /features'] = {
      ...features,
      features: [...features.features, previewFeature('feature.container-workspaces', 'automations')]
    }
    api.answers['GET ' + path] = workspace
    api.answers['GET /container-workspaces'] = [workspace]
    api.answers[`POST ${path}/start`] = { ...workspace, state: 'starting' }
    api.answers[`POST ${path}/delete`] = workspace
  })

  it('refuses a caller without the shared secret', async () => {
    const response = await POST(new Request('http://web/act', { method: 'POST', body: '{}' }))
    expect(response.status).toBe(401)
  })

  it('follows what it started to its end, as a token and never as the console', async () => {
    const sources = new Set<string | null>()
    const answer = globalThis.fetch
    let readings = 0
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      if (url.endsWith(path) || url.endsWith('/start')) {
        sources.add(new Headers(init?.headers).get(requestSourceHeader))
        if (url.endsWith(path) && readings++ === 0)
          return Promise.resolve(Response.json({ ...workspace, state: 'starting' }))
      }
      return answer(url, init)
    })
    const r = await act(step('rebroid.workspace.start', { machine }))
    expect(r).toMatchObject({
      state: 'done',
      outputs: { state: 'running', machine }
    })
    expect(readings).toBeGreaterThan(1)
    expect([...sources]).toEqual([requestSources.token])
  })

  it('refuses the next step of an account that lost the right since', async () => {
    const user = await makeUser('ann', [defaultUserGroupId])
    const read = step('rebroid.notification.listDestinations', {}, { trigger: 'manual' }, user.id)
    api.answers['GET /platform/alerts'] = { destinations: [], rules: [], conditions: [] }
    await act(read)
    await userService.updateUser(user.id, { disabled: true }, { identity: api.identity, requestId: 'test' })
    expect(await act(read)).toEqual({
      state: 'failed',
      certain: true,
      message: 'The account of this workflow cannot run it any more.'
    })
  })

  it.each([
    ['a refusal', () => Response.json({ message: 'It is busy.', code: 'conflict' }, { status: 409 }), true],
    ['a gateway without an answer', () => new Response(null, { status: 502 }), false],
    ['a host that lost the answer', () => Response.json({ code: 'connection_lost' }, { status: 503 }), false],
    [
      'a host that got nothing',
      () => Response.json({ code: 'host_unavailable', retryable: true }, { status: 503 }),
      true
    ],
    ['an answer that is none', () => new Response('<html>'), false],
    ['a broken connection', () => Promise.reject(new TypeError('fetch failed')), false]
  ])('tells whether nothing was done after %s', async (_, respond, certain) => {
    const answer = globalThis.fetch
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
      init?.method === 'POST' ? Promise.resolve(respond()) : answer(url, init)
    )
    expect(await act(step('rebroid.workspace.start', { machine }))).toMatchObject({ state: 'failed', certain })
  })

  it.each([
    ['refused', true],
    ['unreachable', false]
  ])('tells whether a message can have arrived that was %s', async (code, certain) => {
    const id = 'a0000000-0000-4000-8000-000000000001'
    api.answers[`POST /platform/alerts/destinations/${id}/messages`] = {
      id,
      name: 'My phone',
      type: 'ntfy',
      enabled: true,
      openToAll: false,
      server: 'ntfy.example.com',
      lastSentAt: null,
      problem: { code, status: null },
      createdAt: '2026-12-29T10:00:00.000Z'
    }
    const sent = await act(step('rebroid.notification.send', { destination: { id }, text: 'Done' }))
    expect(sent).toMatchObject({ state: 'failed', certain, message: expect.stringMatching(/^My phone .*\.$/) })
    expect(JSON.stringify(sent)).not.toContain('Part of')
  })

  it('knows that nothing was done when it got no further than reading', async () => {
    const answer = globalThis.fetch
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
      url.endsWith('/features') ? Promise.reject(new TypeError('fetch failed')) : answer(url, init)
    )
    expect(await act(step('rebroid.workspace.start', { machine }))).toMatchObject({ state: 'failed', certain: true })
  })

  it('holds a schedule to its limits and a person to none', async () => {
    const remove = { container: { kind: 'container', name: 'web' } }
    const scheduled = await act(step('rebroid.docker.removeContainer', remove, { trigger: 'schedule' }))
    expect(scheduled).toMatchObject({ state: 'failed', certain: true })
    expect(JSON.stringify(scheduled)).toContain('Automations → Schedules → Limits')
    expect(api.changes).toEqual([])
    const byHand = await act(step('rebroid.docker.removeContainer', remove))
    expect(JSON.stringify(byHand)).not.toContain('Limits')
    changeAccessRules({ scheduleRules: { 'docker.remove': true } })
    const allowed = await act(step('rebroid.docker.removeContainer', remove, { trigger: 'schedule' }))
    expect(JSON.stringify(allowed)).not.toContain('Limits')
  })

  // A delivery could make a schedule, and have it do what the delivery itself cannot.
  it.each(['rebroid.docker.restartContainer', 'rebroid.schedule.delete', 'rebroid.backup.create'])(
    'never does %s for a webhook, whatever the limits say',
    async uses => {
      changeAccessRules({ webhookRules: { 'docker.power': true, 'workflow.triggers': true, 'admin.backup': true } })
      const given = {
        'rebroid.docker.restartContainer': { container: { kind: 'container', name: 'web' } },
        'rebroid.schedule.delete': { schedule: { id: 'schedule' } },
        'rebroid.backup.create': { includeUploads: false }
      }[uses]
      expect(await act(step(uses, given, { trigger: 'webhook' }))).toMatchObject({
        state: 'failed',
        certain: true,
        message: expect.stringContaining('can never')
      })
      expect(api.changes).toEqual([])
    }
  )

  it('keeps administrators out of the reach of workflows, and passwords out of that of assistants', async () => {
    const administrator = { username: 'eve', name: 'Eve', groups: [{ id: administratorsGroupId }] }
    expect(await act(step('rebroid.user.create', administrator))).toMatchObject({
      state: 'failed',
      message: expect.stringContaining('Workflows cannot make an account an administrator')
    })
    changeAccessRules({ assistantRules: { 'admin.read': true, 'admin.users': true } })
    const assistant = { trigger: 'schedule', assistant: 'unknown' } as const
    changeAccessRules({ scheduleRules: { 'admin.users': true } })
    expect(await act(step('rebroid.user.create', administrator, assistant))).toMatchObject({
      state: 'failed',
      message: expect.stringContaining('AI assistants cannot')
    })
    const typed = await act(step('rebroid.user.create', { username: 'eve', password: 'typed-secret' }, assistant))
    expect(typed).toMatchObject({ state: 'failed', message: expect.stringContaining('cannot choose passwords') })
  })

  it('leaves an entry in the audit log with the run, also for a refusal', async () => {
    const answer = globalThis.fetch
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const response = await answer(url, init)
      if (url.endsWith('/delete')) api.answers['GET ' + path] = Response.json({ message: 'Gone.' }, { status: 404 })
      return response
    })
    await act(step('rebroid.workspace.delete', { machine, deleteHome: false }))
    await act(
      step('rebroid.docker.removeContainer', { container: { kind: 'container', name: 'web' } }, { trigger: 'webhook' })
    )
    await vi.waitFor(() => {
      const { events } = listAuditEvents({ action: 'automation.step.manage' }, { page: 1, pageSize: 10, sorting: [] })
      expect(events.map(({ outcome, details }) => ({ outcome, details }))).toMatchObject([
        {
          outcome: 'failure',
          details: { result: 'failed', container: [{ id: 'web' }], workflow: { trigger: 'webhook' } }
        },
        { outcome: 'success', details: { machine: [{ id: workspaceId }], workflow: { runId: 'run', stepId: 'step' } } }
      ])
    })
  })
})
