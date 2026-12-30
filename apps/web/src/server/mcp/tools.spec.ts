import { beforeEach, describe, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { authenticateApiToken } from '@/server/auth/api-tokens'
import { externalDeviceClient } from '@/server/orchestrator/external-devices/client'
import { clearFeatureManifest } from '@/server/orchestrator/settings/feature-manifest-cache'
import { writeAccessRules } from '@/server/persistence/access-rules-repository'
import { defaultAccessRules } from '@/shared/model/settings/access-rules'
import { previewFeature } from '@/shared/testing/preview-features'
import { androidWorkflowId, features, runId, target, usePublicMachineApi, workflowId } from '@/test/public-machine-api'
import { admitAssistant } from './access'
import { answerAssistant } from './handler'
import { callTool, tools, toolsFor } from './tools'
import type { ApiTokenScope } from '@/shared/contracts/api-token'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), revalidateTag: vi.fn() }))
vi.mock('next/server', async original => ({ ...(await original<object>()), connection: vi.fn() }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))

describe('the tools of an assistant', () => {
  const api = usePublicMachineApi()
  const container = { kind: 'container', name: 'web' } as const
  const assistant: ApiTokenScope[] = ['machines:control', 'virtual-machines:use']

  const command = (uses: string, needs: string[], more: object = {}) => ({
    uses,
    needs,
    label: '',
    description: `What ${uses} does.`,
    requiredPermissions: ['automations:run'],
    administratorOnly: false,
    inputSchema: { type: 'object' },
    outputs: [{ key: 'text', label: '', type: 'string', description: 'The text.' }],
    editor: {},
    ...more
  })
  const runOf = (stepResults: object[], more: object = {}) => ({
    id: runId,
    ownerUserId: 'admin',
    automationId: 'ephemeral-step-1',
    automationTriggerId: null,
    trigger: 'api',
    status: 'success',
    targetDeviceId: target.uuid,
    targetKind: 'virtual-machine',
    targetHostId: target.hostId,
    targetProfileMode: null,
    targetProfileName: null,
    error: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    startedAt: '2026-01-01T00:00:00.000Z',
    completedAt: '2026-01-01T00:00:01.000Z',
    stepResults,
    ...more
  })
  const result = (uses: string, output: object, more: object = {}) => ({
    stepId: 'step-1',
    uses,
    status: 'success',
    startedAt: '2026-01-01T00:00:00.000Z',
    completedAt: '2026-01-01T00:00:01.000Z',
    output,
    ...more
  })

  const actorFor = (scopes: ApiTokenScope[]) => {
    const credential = api.tokenFor(scopes)
    const request = new Request('https://rebroid.test/api/mcp', { headers: { authorization: `Bearer ${credential}` } })
    return { actor: authenticateApiToken(request, scopes[0]), credential, signal: new AbortController().signal }
  }
  const call = async (name: string, input: unknown, scopes = assistant) => {
    const tool = tools.find(one => one.name === name)!
    const { content, isError } = await callTool(tool, tool.input.parse(input), actorFor(scopes), 'request')
    const words = content[0].type === 'text' ? content[0].text : ''
    return { words, picture: content.find(({ type }) => type === 'image'), isError }
  }
  const started = () => api.changes.find(({ path }) => path === 'POST /automations/steps/runs')?.body

  beforeEach(() => {
    vi.mocked(recordAuditEvent).mockClear()
    api.answers['GET /features'] = {
      ...features,
      features: [
        ...features.features,
        previewFeature('feature.mcp', 'automations'),
        previewFeature('feature.ocr', 'automations')
      ]
    }
    api.answers['GET /automations/commands'] = [
      command('mouse.click', ['pointer']),
      command('screen.capture', ['screen']),
      command('screen.readText', ['screen'], { feature: 'feature.ocr' }),
      command('text.type', ['text']),
      command('machine.start', ['start']),
      command('machine.shutdown', ['stop'], {
        on: { 'container-workspace': { description: 'Deletes files.', losesData: true } }
      }),
      command('machine.readState', ['state']),
      command('machine.forceOff', ['stop'], { losesData: true }),
      command('container.readLogs', ['logs']),
      command('container.exec', ['exec'], { losesData: true, administratorOnly: true })
    ]
    api.answers['POST /automations/steps/runs'] = runOf([], { status: 'queued' })
    api.answers[`GET /automations/runs/${runId}`] = runOf([result('mouse.click', { summary: 'Clicked.' })])
    api.answers[`GET /automations/runs/${runId}/picture`] = {
      picture: { stepId: 'step-2', mimeType: 'image/jpeg', data: 'cGljdHVyZQ==' }
    }
    api.answers['GET /platform/docker/workflow-containers'] = [
      { id: 'a'.repeat(64), name: 'web', image: 'nginx', composeProject: null }
    ]
  })

  it('neither offers nor uses steps whose feature is off', async () => {
    api.answers['GET /features'] = {
      ...features,
      features: [...features.features, previewFeature('feature.mcp', 'automations')]
    }
    expect((await call('list_steps', { type: 'virtual-machine' })).words).not.toContain('screen.readText')
    await call('look', { target })
    expect(started()).toMatchObject({ steps: [{ uses: 'screen.capture' }] })
    expect((started() as { steps: object[] }).steps).toHaveLength(1)
  })

  it('offers the steps of an AI model only while AI is on', async () => {
    const steps = async () => (await call('list_steps', { type: 'device' })).words
    const vision = command('vision.observe', ['screen', 'ai'])
    api.answers['GET /automations/commands'] = [...(api.answers['GET /automations/commands'] as object[]), vision]
    expect(await steps()).toContain('screen.readText')
    expect(await steps()).not.toContain('vision.observe')
    clearFeatureManifest()
    const { features: on, ...manifest } = api.answers['GET /features'] as typeof features
    api.answers['GET /features'] = { ...manifest, features: [...on, previewFeature('feature.ai', 'automations')] }
    expect(await steps()).toContain('vision.observe')
  })

  it('still shows the screen when its text cannot be read', async () => {
    await call('look', { target })
    expect(started()).toMatchObject({
      steps: [{ uses: 'screen.capture' }, { uses: 'screen.readText', onFailure: 'continue' }]
    })
  })

  describe('act', () => {
    const click = { uses: 'mouse.click', with: { x: 0.5, y: 0.5 } }

    it('runs the steps for the token and shows the end', async () => {
      const { words, picture, isError } = await call('act', { target, steps: [click] })
      expect(started()).toMatchObject({
        ownerUserId: expect.any(String),
        apiTokenId: expect.any(String),
        target,
        steps: [click],
        endWithPicture: true
      })
      expect(words).toContain(`Run ${runId} succeeded.`)
      expect(words).toContain('1. mouse.click: success. Clicked.')
      expect(picture).toEqual({ type: 'image', data: 'cGljdHVyZQ==', mimeType: 'image/jpeg' })
      expect(isError).toBeUndefined()
    })

    it('adds no picture for an account that may not take one', async () => {
      const all = api.answers['GET /automations/commands'] as { uses: string }[]
      api.answers['GET /automations/commands'] = all.map(one =>
        one.uses === 'screen.capture' ? { ...one, requiredPermissions: ['unknown:permission'] } : one
      )
      const { isError } = await call('act', { target, steps: [{ uses: 'machine.start' }] })
      expect(isError).toBeUndefined()
      expect(started()).toMatchObject({ steps: [{ uses: 'machine.start' }] })
      expect(started()).not.toHaveProperty('endWithPicture')
    })

    it('refuses a step that loses data and names the other tool', async () => {
      const step = { uses: 'machine.forceOff', with: {} }
      const refused = await call('act', { target, steps: [click, step] })
      expect(refused).toMatchObject({
        isError: true,
        words: expect.stringMatching(/act_irreversibly\.\n- machine\.forceOff: What machine\.forceOff does\.$/)
      })
      expect(started()).toBeUndefined()

      await call('act_irreversibly', { target, step })
      expect(started()).toMatchObject({ steps: [step] })
    })

    it('knows on which kinds of machine a step loses data', async () => {
      const step = { uses: 'machine.shutdown', with: {} }
      const workspace = { kind: 'container-workspace', id: workflowId } as const
      const scopes: ApiTokenScope[] = [...assistant, 'container-workspaces:use']
      expect((await call('act', { target: workspace, steps: [step] }, scopes)).words).toContain(
        '- machine.shutdown: Deletes files.'
      )
      expect(started()).toBeUndefined()

      const listed = async (type: string) =>
        JSON.parse((await call('list_steps', { type }, scopes)).words).find(
          ({ uses }: { uses: string }) => uses === step.uses
        )
      expect(await listed('container-workspace')).toMatchObject({ losesData: true, description: 'Deletes files.' })
      expect(await listed('virtual-machine')).toEqual({
        uses: step.uses,
        description: 'What machine.shutdown does.'
      })
      expect((await call('act', { target, steps: [step] }, scopes)).isError).toBeUndefined()
    })

    it('says that an uncertain step may have happened', async () => {
      api.answers[`GET /automations/runs/${runId}`] = runOf(
        [result('mouse.click', { commandOutcome: 'uncertain' }, { status: 'failed', error: 'No answer came.' })],
        { status: 'failed', error: 'No answer came.' }
      )
      const { words, isError } = await call('act', { target, steps: [click] })
      expect(words).toContain('1. mouse.click: uncertain. No answer came.')
      expect(words).toContain('This may have happened. Look before you repeat it.')
      expect(isError).toBe(true)
    })

    it('answers with the id when the run takes long', async () => {
      api.answers[`GET /automations/runs/${runId}`] = runOf([], { status: 'running' })
      vi.useFakeTimers({ toFake: ['Date'] })
      try {
        const answer = call('act', { target, steps: [click] })
        await vi.waitFor(() => expect(api.reads.some(({ path }) => path.endsWith(runId))).toBe(true))
        vi.setSystemTime(Date.now() + 30_000)
        const { words, isError } = await answer
        expect(words).toContain(`Run ${runId} is still going. Read on with get_run.`)
        expect(isError).toBeUndefined()
      } finally {
        vi.useRealTimers()
      }
    })

    it('records the machine and the steps, and never what was typed', async () => {
      await call('act', { target, steps: [{ uses: 'text.type', with: { text: 'hunter2' } }] })
      expect(recordAuditEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'mcp.tool',
          details: expect.objectContaining({ tool: 'act', uses: ['text.type'], targetDeviceId: target.uuid })
        })
      )
      const mcpEntries = vi.mocked(recordAuditEvent).mock.calls.filter(([{ action }]) => action === 'mcp.tool')
      expect(JSON.stringify(mcpEntries)).not.toContain('hunter2')
    })
  })

  describe('what the token may reach', () => {
    it('needs the scope of the kind of machine', async () => {
      const { words, isError } = await call('look', { target }, ['machines:control'])
      expect(words).toContain('virtual-machines:use')
      expect(isError).toBe(true)
      expect(JSON.parse((await call('list_machines', {}, ['machines:control'])).words).machines).toEqual([])
      expect(started()).toBeUndefined()
    })

    it('reaches Docker containers only while an administrator allows it', async () => {
      const scopes: ApiTokenScope[] = ['machines:control', 'containers:use']
      expect((await call('look', { target: container }, scopes)).words).toMatch(/administrator does not let/)
      expect(JSON.parse((await call('list_machines', {}, scopes)).words).machines).toEqual([])
      expect(started()).toBeUndefined()

      writeAccessRules({ ...defaultAccessRules, dockerContainers: true })
      expect(JSON.parse((await call('list_machines', {}, scopes)).words).machines).toEqual([
        { name: 'web', type: 'container', target: container }
      ])
      await call('look', { target: container }, scopes)
      expect(started()).toMatchObject({ steps: [{ uses: 'machine.readState' }, { uses: 'container.readLogs' }] })
    })

    it('offers and runs shell commands only within the rules', async () => {
      writeAccessRules({ ...defaultAccessRules, dockerContainers: true })
      const scopes: ApiTokenScope[] = ['machines:control', 'containers:use']
      const shell: ApiTokenScope[] = [...scopes, 'machines:shell']
      const listed = async (of: ApiTokenScope[]) => (await call('list_steps', { type: 'container' }, of)).words
      expect(await listed(scopes)).not.toContain('container.exec')
      expect(await listed(shell)).toContain('container.exec')

      const exec = (line: string[], of: ApiTokenScope[]) =>
        call('act_irreversibly', { target: container, step: { uses: 'container.exec', with: { command: line } } }, of)
      expect((await exec(['ls'], scopes)).words).toContain('machines:shell')
      expect((await exec(['rm', '-rf', '/data'], shell)).words).toContain('not on the administrator')
      expect(started()).toBeUndefined()
      expect((await exec(['ls', '/data'], shell)).isError).toBeUndefined()
    })

    it('keeps what the administrator blocks out of steps, tools and workflows', async () => {
      const scopes: ApiTokenScope[] = [...assistant, 'runs:start', 'workflows:write']
      const names = () => toolsFor(actorFor(scopes).actor).map(({ name }) => name)
      const forceOff = { target, step: { uses: 'machine.forceOff', with: {} } }
      expect(names()).toEqual(expect.arrayContaining(['run_workflow', 'save_workflow']))
      writeAccessRules({
        ...defaultAccessRules,
        assistantActions: {
          ...defaultAccessRules.assistantActions,
          stopMachines: false,
          runWorkflows: false,
          saveWorkflows: false
        }
      })
      const steps = (await call('list_steps', { type: 'virtual-machine' })).words
      expect(steps).not.toContain('machine.forceOff')
      expect(steps).toContain('machine.start')
      expect((await call('act_irreversibly', forceOff)).words).toContain('does not let AI assistants stop')
      expect(names()).not.toContain('run_workflow')
      expect(names()).not.toContain('save_workflow')
      // A client can still know the tool from before.
      expect((await call('run_workflow', { workflowId, target, key: 'k' }, scopes)).words).toContain('run or schedule')
      expect(api.changes).toEqual([])
    })

    it('tells a token only of the tools it can use', () => {
      const names = (scopes: ApiTokenScope[]) => toolsFor(actorFor(scopes).actor).map(({ name }) => name)
      expect(names(assistant)).not.toContain('run_workflow')
      expect(names([...assistant, 'runs:start'])).toContain('run_workflow')
    })

    it('reads and cancels one-off runs of its own, and others only with the scopes', async () => {
      const runOfToken = (apiTokenId?: string) => {
        api.answers[`GET /automations/runs/${runId}`] = runOf([], { apiTokenId })
      }
      const { actor, ...rest } = actorFor(assistant)
      const ask = async (name: string, scopes = actor.scopes) => {
        const tool = tools.find(one => one.name === name)!
        const { content } = await callTool(tool, { runId }, { ...rest, actor: { ...actor, scopes } }, 'request')
        return JSON.stringify(content)
      }
      api.answers[`POST /automations/runs/${runId}/cancel`] = runOf([], { status: 'canceled' })
      runOfToken(actor.tokenId)
      expect(await ask('get_run')).toContain('succeeded')
      expect(await ask('cancel_run')).toContain('was canceled')
      api.changes = []
      for (const other of ['another-token', undefined]) {
        runOfToken(other)
        expect(await ask('get_run')).toContain('needs the scope runs:read')
        expect(await ask('cancel_run')).toContain('needs the scope runs:cancel')
      }
      expect(api.changes).toEqual([])
      expect(await ask('get_run', [...assistant, 'runs:read'])).toContain('succeeded')
    })

    it('reads the run of a saved workflow only with the scope for runs', async () => {
      api.answers[`GET /automations/runs/${runId}`] = runOf([], { automationId: workflowId })
      expect((await call('get_run', { runId })).words).toContain('runs:read')
      expect((await call('get_run', { runId }, [...assistant, 'runs:read'])).words).toContain('succeeded')
    })
  })

  describe('workflows', () => {
    it('starts one once for its key', async () => {
      const scopes: ApiTokenScope[] = [...assistant, 'runs:start']
      await call('run_workflow', { workflowId, target, key: 'first' }, scopes)
      expect(api.changes[0]).toMatchObject({
        path: `POST /automations/${workflowId}/api-runs`,
        body: { target, deliveryKey: expect.any(String), requestDigest: expect.any(String) }
      })
      expect(recordAuditEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'mcp.tool',
          details: expect.objectContaining({
            tool: 'run_workflow',
            workflowId,
            targetHostId: target.hostId,
            targetDeviceId: target.uuid
          })
        })
      )
    })

    it('repeats a request on a device that reconnected as the same request', async () => {
      const scopes: ApiTokenScope[] = [...assistant, 'runs:start']
      const { actor, ...rest } = actorFor(scopes)
      const tool = tools.find(({ name }) => name === 'run_workflow')!
      const phone = '33333333-3333-4333-8333-333333333333'
      const attachments = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', null]
      api.answers[`POST /automations/${androidWorkflowId}/api-runs`] = { id: runId }
      api.answers['GET /automations/commands'] = [command('android.key', ['pointer'])]
      api.answers[`GET /devices/${phone}/viewer-runtime`] = Response.json({ message: 'Unknown.' }, { status: 404 })
      const bodies = []
      for (const attachmentId of attachments) {
        vi.spyOn(externalDeviceClient, 'get').mockResolvedValue({
          ownerUserId: actor.ownerUserId,
          transport: 'usb',
          connection: { state: attachmentId ? 'ready' : 'offline', attachmentId }
        } as never)
        const input = { workflowId: androidWorkflowId, target: { kind: 'device', id: phone }, key: 'first' }
        const answer = await callTool(tool, tool.input.parse(input), { ...rest, actor }, 'request')
        expect(answer.content[0]).toMatchObject({ text: expect.stringContaining('succeeded') })
        bodies.push(api.changes.at(-1)?.body as { attachmentId?: string; requestDigest: string })
      }
      expect(bodies.map(({ attachmentId }) => attachmentId ?? null)).toEqual(attachments)
      expect(new Set(bodies.map(({ requestDigest }) => requestDigest)).size).toBe(1)
    })

    it('does not save what does not pass the check, and says why', async () => {
      api.answers['POST /automations/validate-yaml'] = {
        valid: false,
        definition: null,
        yaml: null,
        errors: ['steps[0] is unknown.']
      }
      const { words, isError } = await call('save_workflow', { yaml: 'kind: x' }, [...assistant, 'workflows:write'])
      expect(words).toContain('steps[0] is unknown.')
      expect(isError).toBe(true)
      expect(api.changes).toEqual([])
    })
  })

  describe('the protocol', () => {
    const send = async (method: string, params: object = {}, scopes = assistant, headers: object = {}) => {
      const response = await answerAssistant(
        new Request('https://rebroid.test/api/mcp', {
          method: 'POST',
          headers: {
            authorization: `Bearer ${api.tokenFor(scopes)}`,
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
            ...headers
          },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
        })
      )
      const body = await response.text()
      return { status: response.status, body: JSON.parse(body.match(/^data: (.*)$/m)?.[1] ?? body) }
    }

    it('greets a client of an earlier revision', async () => {
      const { body } = await send('initialize', {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'test', version: '1' }
      })
      expect(body.result).toMatchObject({ serverInfo: { name: 'rebroid' }, instructions: expect.any(String) })
    })

    it('lists the tools with their schemas and which of them destroy', async () => {
      const { body } = await send('tools/list')
      const listed = new Map<string, { inputSchema: { type: string }; annotations: Record<string, boolean> }>(
        body.result.tools.map((tool: { name: string }) => [tool.name, tool])
      )
      expect([...listed.keys()]).not.toContain('run_workflow')
      expect(listed.get('look')?.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false })
      expect(listed.get('act_irreversibly')?.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true })
      for (const { inputSchema } of listed.values()) expect(inputSchema.type).toBe('object')
    })

    it('calls a tool within the one request', async () => {
      const step = { uses: 'mouse.click', with: { x: 0.5, y: 0.5 } }
      const { body } = await send('tools/call', { name: 'act', arguments: { target, steps: [step] } })
      expect(body.result.content).toEqual([
        { type: 'text', text: expect.stringContaining('succeeded') },
        { type: 'image', data: 'cGljdHVyZQ==', mimeType: 'image/jpeg' }
      ])
    })

    it('runs nothing for an input that does not fit', async () => {
      const { body } = await send('tools/call', { name: 'act', arguments: { target, steps: [] } })
      expect(body.error ?? body.result.isError).toBeTruthy()
      expect(started()).toBeUndefined()
    })

    it('refuses in plain HTTP who may not connect', async () => {
      expect(await send('tools/list', {}, ['runs:start'])).toMatchObject({ status: 403 })
      expect(await send('tools/list', {}, assistant, { authorization: 'Bearer nope' })).toMatchObject({ status: 401 })
    })

    it('has no stream to listen to', async () => {
      const response = await answerAssistant(
        new Request('https://rebroid.test/api/mcp', {
          headers: { authorization: `Bearer ${api.tokenFor(assistant)}`, accept: 'text/event-stream' }
        })
      )
      expect(response.status).toBe(405)
    })
  })

  describe('who gets in', () => {
    const ask = (headers: Record<string, string> = {}, scopes = assistant) =>
      admitAssistant(
        new Request('https://rebroid.test/api/mcp', {
          method: 'POST',
          headers: { authorization: `Bearer ${api.tokenFor(scopes)}`, ...headers }
        })
      )

    it('is a program with a token for it', async () => {
      await expect(ask()).resolves.toMatchObject({ actor: { scopes: assistant } })
      await expect(ask({}, ['runs:start'])).rejects.toMatchObject({ status: 403 })
      await expect(ask({ authorization: 'Bearer nope' })).rejects.toMatchObject({ status: 401 })
    })

    it('is no web page and nobody with cookies', async () => {
      await expect(ask({ origin: 'https://rebroid.test' })).rejects.toMatchObject({ status: 403 })
      await expect(ask({ cookie: 'session=1' })).rejects.toMatchObject({ status: 403 })
    })

    it('is nobody while the feature is off', async () => {
      api.answers['GET /features'] = features
      await expect(ask()).rejects.toMatchObject({ status: 404 })
    })
  })
})
