import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { recordAuditEvent } from '@/server/audit/events'
import { authenticateApiToken } from '@/server/auth/api-tokens'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { containerWorkspacesClient } from '@/server/orchestrator/container-workspaces/client'
import { externalDeviceClient } from '@/server/orchestrator/external-devices/client'
import { clearFeatureManifest } from '@/server/orchestrator/settings/feature-manifest-cache'
import { writeAccessRules } from '@/server/persistence/access-rules-repository'
import { changeOwnAssistantLimits } from '@/server/persistence/own-assistant-limits-repository'
import { namedActions } from '@/server/public-api/named-actions'
import { defaultAccessRules } from '@/shared/model/settings/access-rules'
import { previewFeature } from '@/shared/testing/preview-features'
import {
  androidWorkflowId,
  features,
  runId,
  schedule,
  target,
  usePublicMachineApi,
  workflowId
} from '@/test/public-machine-api'
import { admitAssistant } from './access'
import { answerAssistant } from './handler'
import { onceForKey } from './repeated-requests'
import { callTool, tools, toolsFor } from './tools'
import type { ApiTokenScope } from '@/shared/contracts/api-token'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), revalidateTag: vi.fn() }))
vi.mock('next/server', async original => ({ ...(await original<object>()), connection: vi.fn() }))
vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))

describe('the tools of an assistant', () => {
  const api = usePublicMachineApi()
  const machine = 'debian'
  const targetId = `${target.hostId}/${target.uuid}`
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

  const allowContainers = () =>
    writeAccessRules({
      ...defaultAccessRules,
      assistantRules: { ...defaultAccessRules.assistantRules, 'docker.read': true, 'docker.power': true }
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
    api.answers['GET /automations/runs/busy-machines'] = []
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
    await call('look', { machine })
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
    await call('look', { machine, show: 'both' })
    expect(started()).toMatchObject({
      steps: [{ uses: 'screen.capture' }, { uses: 'screen.readText', onFailure: 'continue' }]
    })
  })

  describe('act', () => {
    const click = { uses: 'mouse.click', with: { x: 0.5, y: 0.5 } }

    it('runs the steps for the token and shows the end', async () => {
      const { words, picture, isError } = await call('act', { machine, steps: [click] })
      expect(started()).toMatchObject({
        ownerUserId: expect.any(String),
        apiTokenId: expect.any(String),
        target,
        steps: [click],
        endWithPicture: true
      })
      expect(words).toContain(`Run ${runId} succeeded.`)
      expect(words).toContain('1. mouse.click: Clicked.')
      expect(picture).toEqual({ type: 'image', data: 'cGljdHVyZQ==', mimeType: 'image/jpeg' })
      expect(isError).toBeUndefined()
    })

    it('refuses a step that loses data and names the other tool', async () => {
      const step = { uses: 'machine.forceOff', with: {} }
      const refused = await call('act', { machine, steps: [click, step] })
      expect(refused).toMatchObject({
        isError: true,
        words: expect.stringMatching(/act_irreversibly\.\n- machine\.forceOff: What machine\.forceOff does\.$/)
      })
      expect(started()).toBeUndefined()

      await call('act_irreversibly', { machine, step })
      expect(started()).toMatchObject({ steps: [step] })
    })

    it('knows on which kinds of machine a step loses data', async () => {
      const step = { uses: 'machine.shutdown', with: {} }
      const manifest = api.answers['GET /features'] as typeof features
      api.answers['GET /features'] = {
        ...manifest,
        features: [...manifest.features, previewFeature('feature.container-workspaces', 'automations')]
      }
      const workspace = { id: workflowId, name: 'desk', state: 'running', ownerUserId: api.identity.userId, image: {} }
      vi.spyOn(containerWorkspacesClient, 'list').mockResolvedValue({ workspaces: [workspace] } as never)
      const scopes: ApiTokenScope[] = [...assistant, 'container-workspaces:use']
      expect((await call('act', { machine: 'desk', steps: [step] }, scopes)).words).toContain(
        '- machine.shutdown: Deletes files.'
      )
      expect(started()).toBeUndefined()

      const listed = async (type: string) => (await call('list_steps', { type }, scopes)).words
      expect(await listed('container-workspace')).toMatch(
        /\nOnly with act_irreversibly:\n[^]*machine\.shutdown: Deletes files\./
      )
      expect(await listed('virtual-machine')).toMatch(
        /machine\.shutdown: What machine\.shutdown does\.\n[^]*Only with act_irreversibly:/
      )
      expect((await call('act', { machine, steps: [step] }, scopes)).isError).toBeUndefined()
    })

    it('keeps the end of a long log and says how to read the rest', async () => {
      const log = `${'old line\n'.repeat(5_000)}the crash`
      api.answers[`GET /automations/runs/${runId}`] = runOf([result('container.readLogs', { log })])
      const { words } = await call('act', { machine, steps: [click] })
      expect(words).toContain('the crash')
      expect(words).toMatch(/log \(\d+ earlier lines are left out\):/)
      expect(words).toContain('get_run with this id, step 1 and detail "full" has more')
      expect(words.length).toBeLessThan(7_300)
      const whole = (await call('get_run', { runId, step: 1, detail: 'full' }, [...assistant, 'runs:read'])).words
      expect(whole.length).toBeGreaterThan(30_000)
      expect(api.changes).toHaveLength(1)
    })

    it('says that an uncertain step may have happened', async () => {
      api.answers[`GET /automations/runs/${runId}`] = runOf(
        [result('mouse.click', { commandOutcome: 'uncertain' }, { status: 'failed', error: 'No answer came.' })],
        { status: 'failed', error: 'No answer came.' }
      )
      const { words, isError } = await call('act', { machine, steps: [click] })
      expect(words).toContain('1. mouse.click: uncertain. No answer came.')
      expect(words).toContain('This may have happened. Look before you repeat it.')
      expect(isError).toBe(true)
    })

    it('takes a picture when it helps, or as it was told', async () => {
      const ends = async (uses: string, picture?: string) => {
        api.changes = []
        await call('act', { machine, steps: [{ uses }], ...(picture && { picture }) })
        return (started() as { endWithPicture?: boolean }).endWithPicture ?? false
      }
      expect(await ends('mouse.click')).toBe(true)
      expect(await ends('machine.start')).toBe(false)
      expect(await ends('machine.start', 'always')).toBe(true)
      expect(await ends('mouse.click', 'never')).toBe(false)
      const { picture } = await call('act', { machine, steps: [click], picture: 'never' })
      expect(picture).toBeUndefined()
    })

    it('asks for a smaller picture of a phone than of a desktop, and for the whole one with detail "full"', async () => {
      const asked = vi.spyOn(orchestratorAutomationsClient, 'getRunPicture')
      const sizeFor = async (targetKind: string, detail?: string) => {
        asked.mockClear()
        api.answers[`GET /automations/runs/${runId}`] = runOf([result('mouse.click', {})], { targetKind })
        await call('get_run', { runId, detail }, [...assistant, 'runs:read'])
        return asked.mock.calls.map(([, , , maxSide]) => maxSide)
      }
      expect(await sizeFor('managed')).toEqual([960])
      expect(await sizeFor('external')).toEqual([960])
      expect(await sizeFor('virtual-machine')).toEqual([undefined])
      // Nobody kept the whole picture here, so the largest that the orchestrator makes is the next best.
      expect(await sizeFor('managed', 'full')).toEqual([undefined])
    })

    it('shows the screen after a failure with one more run, which repeats no step', async () => {
      const failed = runOf([result('machine.start', {}, { status: 'failed', error: 'No.' })], { status: 'failed' })
      const pictureRun = 'b96f2516-d545-4083-aeb6-75ddbb9520a4'
      api.answers[`GET /automations/runs/${runId}`] = failed
      api.answers[`GET /automations/runs/${pictureRun}`] = { ...runOf([result('screen.capture', {})]), id: pictureRun }
      api.answers[`GET /automations/runs/${runId}/picture`] = { picture: null }
      api.answers[`GET /automations/runs/${pictureRun}/picture`] = {
        picture: { stepId: 'step-1', mimeType: 'image/jpeg', data: 'cGljdHVyZQ==' }
      }
      const starts = [runId, pictureRun]
      vi.spyOn(orchestratorAutomationsClient, 'runSteps').mockImplementation((_, input) => {
        api.changes.push({ path: 'POST /automations/steps/runs', body: input })
        return Promise.resolve({ ...runOf([], { status: 'queued' }), id: starts.shift() } as never)
      })
      const { picture, isError } = await call('act', { machine, steps: [{ uses: 'machine.start' }] })
      expect(isError).toBe(true)
      expect(picture).toMatchObject({ mimeType: 'image/jpeg' })
      expect(
        api.changes.map(({ body }) => (body as { steps: { uses: string }[] }).steps.map(({ uses }) => uses))
      ).toEqual([['machine.start'], ['screen.capture']])
    })

    it('tells what a step takes when its input was wrong', async () => {
      api.answers['POST /automations/steps/runs'] = Response.json(
        { message: 'Invalid input for mouse.click: x is too large.' },
        { status: 400 }
      )
      const schema = { type: 'object', properties: { x: { type: 'number', minimum: 0, maximum: 1 } }, required: ['x'] }
      api.answers['GET /automations/commands'] = [command('mouse.click', ['pointer'], { inputSchema: schema })]
      const { words } = await call('act', { machine, steps: [click] })
      expect(words).toContain('x is too large.\nmouse.click takes { x: number(0..1) }')
    })

    it('answers with the id when the run takes long', async () => {
      api.answers[`GET /automations/runs/${runId}`] = runOf([], { status: 'running' })
      vi.useFakeTimers({ toFake: ['Date'] })
      try {
        const answer = call('act', { machine, steps: [click] })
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
      await call('act', { machine, steps: [{ uses: 'text.type', with: { text: 'hunter2' } }] })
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
      const { words, isError } = await call('look', { machine: targetId }, ['machines:control'])
      expect(words).toContain('virtual-machines:use')
      expect(isError).toBe(true)
      expect((await call('list_machines', {}, ['machines:control'])).words).toBe('[Nothing.]')
      expect(started()).toBeUndefined()
    })

    it('reaches Docker containers only while an administrator allows it', async () => {
      const scopes: ApiTokenScope[] = ['machines:control', 'containers:use']
      expect((await call('look', { machine: 'container/web' }, scopes)).words).toMatch(/administrator does not let/)
      expect((await call('list_machines', {}, scopes)).words).toBe('[Nothing.]')
      expect(started()).toBeUndefined()

      allowContainers()
      expect((await call('list_machines', {}, scopes)).words).toBe(
        'name | type\nweb | container\n[Not shown: id. Read them with detail "full".]'
      )
      await call('look', { machine: 'web' }, scopes)
      expect(started()).toMatchObject({ steps: [{ uses: 'machine.readState' }, { uses: 'container.readLogs' }] })
    })

    it('offers and runs shell commands only within the rules', async () => {
      allowContainers()
      const scopes: ApiTokenScope[] = ['machines:control', 'containers:use']
      const shell: ApiTokenScope[] = [...scopes, 'machines:shell']
      const listed = async (of: ApiTokenScope[]) => (await call('list_steps', { type: 'container' }, of)).words
      expect(await listed(scopes)).not.toContain('container.exec')
      expect(await listed(shell)).toContain('container.exec')

      const exec = (line: string[], of: ApiTokenScope[]) =>
        call('act_irreversibly', { machine: 'web', step: { uses: 'container.exec', with: { command: line } } }, of)
      expect((await exec(['ls'], scopes)).words).toContain('machines:shell')
      expect((await exec(['rm', '-rf', '/data'], shell)).words).toContain('not on the administrator')
      expect(started()).toBeUndefined()
      expect((await exec(['ls', '/data'], shell)).isError).toBeUndefined()
    })

    it('keeps what the administrator blocks out of steps, tools and workflows', async () => {
      const scopes: ApiTokenScope[] = [...assistant, 'runs:start', 'workflows:write']
      const names = () => toolsFor(actorFor(scopes).actor).map(({ name }) => name)
      const forceOff = { machine, step: { uses: 'machine.forceOff', with: {} } }
      expect(names()).toEqual(expect.arrayContaining(['run_workflow', 'save_workflow']))
      writeAccessRules({
        ...defaultAccessRules,
        assistantRules: {
          ...defaultAccessRules.assistantRules,
          'vm.forceOff': false,
          'workflow.run': false,
          'workflow.write': false
        }
      })
      const steps = (await call('list_steps', { type: 'virtual-machine' })).words
      expect(steps).not.toContain('machine.forceOff')
      expect(steps).toContain('machine.start')
      expect((await call('act_irreversibly', forceOff)).words).toContain('does not let AI assistants force off')
      expect(names()).not.toContain('run_workflow')
      expect(names()).not.toContain('save_workflow')
      // A client can still know the tool from before.
      expect((await call('run_workflow', { workflowId, machine, key: 'k' }, scopes)).words).toContain('run or cancel')
      expect(api.changes).toEqual([])
    })

    it('holds an assistant to the limits of its owner as well, at once and over each way in', async () => {
      const scopes: ApiTokenScope[] = [...assistant, 'runs:start', 'workflows:read', 'workflows:write']
      const { actor, credential } = actorFor(scopes)
      const actions = async () => (await call('list_actions', { area: 'schedule' }, scopes)).words
      expect(await actions()).toContain('schedule.delete')
      changeOwnAssistantLimits(actor.ownerUserId, {
        assistantRules: { 'vm.start': false, 'workflow.triggers': false, 'workflow.write': false }
      })
      expect(await actions()).not.toContain('schedule.delete')
      expect(toolsFor(actor).map(({ name }) => name)).not.toContain('save_workflow')
      const start = { machine, steps: [{ uses: 'machine.start', with: {} }] }
      expect((await call('list_steps', { type: 'virtual-machine' })).words).not.toContain('machine.start')
      expect((await call('act', start)).words).toContain('Your own limits')
      // The saved workflow starts the machine.
      expect((await call('run_workflow', { workflowId, machine, key: 'k' }, scopes)).words).toContain('(vm.start)')
      expect(await api.send(credential, 'DELETE', '/schedules/schedule')).toMatchObject({
        status: 403,
        body: { error: { message: expect.stringContaining('Your own limits') } }
      })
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
      await call('run_workflow', { workflowId, machine, key: 'first' }, scopes)
      expect(api.changes[0]).toMatchObject({
        path: `POST /automations/${workflowId}/api-runs`,
        body: { target, deliveryKey: expect.any(String), requestDigest: expect.any(String) }
      })
      expect(api.changes[0].body).not.toHaveProperty('useCurrentProfile')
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
      api.answers['GET /features'] = {
        ...features,
        features: [...features.features, previewFeature('feature.android', 'automations')]
      }
      api.answers['GET /devices/gallery'] = []
      vi.stubEnv('EXTERNAL_ADB_BROKER_SECRET', 'secret')
      vi.spyOn(externalDeviceClient, 'availability').mockResolvedValue({ enabled: true } as never)
      vi.spyOn(externalDeviceClient, 'list').mockResolvedValue([
        { id: phone, name: 'Pixel', ownerUserId: actor.ownerUserId, connection: { state: 'ready' } }
      ] as never)
      api.answers[`GET /devices/${phone}/viewer-runtime`] = Response.json({ message: 'Unknown.' }, { status: 404 })
      const bodies = []
      for (const attachmentId of attachments) {
        vi.spyOn(externalDeviceClient, 'get').mockResolvedValue({
          ownerUserId: actor.ownerUserId,
          transport: 'usb',
          connection: { state: attachmentId ? 'ready' : 'offline', attachmentId }
        } as never)
        const input = { workflowId: androidWorkflowId, machine: phone, key: 'first' }
        const answer = await callTool(tool, tool.input.parse(input), { ...rest, actor }, 'request')
        expect(answer.content[0]).toMatchObject({ text: expect.stringContaining('succeeded') })
        bodies.push(api.changes.at(-1)?.body as { attachmentId?: string; requestDigest: string })
      }
      expect(bodies.map(({ attachmentId }) => attachmentId ?? null)).toEqual(attachments)
      expect(new Set(bodies.map(({ requestDigest }) => requestDigest)).size).toBe(1)
    })

    it('tells which steps a saved workflow can have without a machine, and offers none of them on one', async () => {
      const writing: ApiTokenScope[] = [...assistant, 'workflows:write', 'runs:start', 'virtual-machines:write']
      const listed = (await call('list_steps', { type: 'none' }, writing)).words
      expect(listed).toContain('workflow.run: ')
      expect(listed).toMatch(/^rebroid\.vm: .*createFromTemplate.*delete\*/m)
      // The token lacks the scope to make backups, so it could not save such a workflow.
      expect(listed).not.toContain('rebroid.backup')
      const one = (await call('list_steps', { type: 'none', uses: ['rebroid.vm.delete'] }, writing)).words
      expect(one).toContain('rebroid.vm.delete (can lose data)')
      expect(one).toContain('objects: machine is virtual-machine')
      expect((await call('list_steps', { type: 'virtual-machine' }, writing)).words).not.toContain('rebroid.')
      const acted = await call('act', { machine, steps: [{ uses: 'rebroid.vm.delete', with: {} }] }, writing)
      expect(acted.isError).toBe(true)
      expect(api.changes).toEqual([])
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

  describe('actions', () => {
    const scopes: ApiTokenScope[] = [...assistant, 'workflows:read', 'workflows:write', 'apks:read']
    const listed = async (input: object, of = scopes) => (await call('list_actions', input, of)).words
    const schedules = async (of = scopes) => listed({ area: 'schedule' }, of)
    const remove = { action: 'schedule.delete', params: { id: 'schedule' } }

    it('has a name of its own for each, and one tool that runs it', () => {
      expect(new Set(namedActions.map(({ name }) => name)).size).toBe(namedActions.length)
      expect(namedActions.filter(({ op, losesData }) => op.method === 'GET' && losesData)).toEqual([])
    })

    it('lists what the token, its owner and the administrator allow', async () => {
      expect(await listed({})).toMatch(/^schedule \(\d+\): /m)
      expect(await listed({})).not.toMatch(/^android /m)
      expect(await listed({}, [...scopes, 'users:read'])).not.toMatch(/^user /m)
      expect(await schedules()).toMatch(
        /^With read:\n[^]*schedule\.list: [^]*With manage_irreversibly:\nschedule\.delete: /
      )
      writeAccessRules({
        ...defaultAccessRules,
        assistantRules: { ...defaultAccessRules.assistantRules, 'workflow.triggers': false }
      })
      expect(await schedules()).toContain('schedule.list')
      expect(await schedules()).not.toContain('schedule.delete')
      expect((await call('manage_irreversibly', { ...remove, key: 'a' }, scopes)).words).toContain('workflow.triggers')
      expect(api.changes).toEqual([])
    })

    it('finds actions by their words, and names the closest of one that does not exist', async () => {
      expect(await listed({ search: 'DELETE schedule' })).toMatch(
        /^With manage_irreversibly:\nschedule\.delete: [^\n]+$/
      )
      expect(await listed({ actions: ['schedule.remove'] })).toContain('schedule.')
      expect(await listed({ area: 'schedules' })).toContain('The closest areas: schedule')
    })

    it('describes what an action takes, without what its name says', async () => {
      const manifest = api.answers['GET /features'] as typeof features
      const phones = previewFeature('feature.external-devices', 'automations')
      api.answers['GET /features'] = { ...manifest, features: [...manifest.features, phones] }
      const verify = await listed({ actions: ['phone.verify'] }, [...scopes, 'devices:write'])
      expect(verify).toMatch(/body: \{\s+attemptId: [^]*proof: /)
      expect(verify).not.toContain('action:')
      const update = await listed({ actions: ['schedule.update'] })
      expect(update).toMatch(/schedule\.update \(manage\): [^]*\nparams: \{ id \}\nbody: \{/)
      expect(update).toContain('`Machine` is the name or id of a machine.')
    })

    it('reads the part of a list that was asked for', async () => {
      const all = Array.from({ length: 25 }, (_, number) => ({ ...schedule, name: `Nightly ${number + 1}` }))
      const pages = vi
        .spyOn(orchestratorAutomationsClient, 'listTriggersGrid')
        .mockImplementation((_, { page = 1, pageSize = 20 } = {}) =>
          Promise.resolve({
            items: all.slice((page - 1) * pageSize, page * pageSize),
            total: all.length,
            page,
            pageSize
          } as never)
        )
      const { words } = await call('read', { action: 'schedule.list', after: 3, limit: 10 }, scopes)
      expect(words).toContain('Nightly 4')
      expect(words).not.toMatch(/Nightly (?:3|14)\b/)
      expect(pages).toHaveBeenCalledTimes(2)
      expect(words).toContain('[4-13 of 25. More with after: 13.]')
      expect(words).not.toContain('createdAt |')
      expect(words).toMatch(/\[Not shown: targetDeviceId\./)
      const wrong = await call('read', { action: 'schedule.list', query: { page: 2 } }, scopes)
      expect(wrong.words).toContain('Use search, limit and after beside query.')
      const field = await call('read', { action: 'schedule.list', fields: ['nam'] }, scopes)
      expect(field.words).toMatch(/There is no field nam\. The closest: name/)
      // Named, and not told to be empty.
      const inside = await call('read', { action: 'schedule.list', fields: ['triggerConfig.cron'] }, scopes)
      expect(inside.words).toContain('There is no field triggerConfig.cron.')
      // The orchestrator answers with its last page in place of one behind it.
      const behind = await call('read', { action: 'schedule.list', after: 500 }, scopes)
      expect(behind.words).toBe('[There are only 25.]')
    })

    it('keeps the newest lines of a long log', async () => {
      allowContainers()
      api.answers['GET /platform/docker/hosts/local/containers/web/logs'] = {
        source: 'container',
        collectedAt: '2026-01-01T00:00:00.000Z',
        entries: Array.from({ length: 1000 }, (_, number) => ({
          stream: 'stdout',
          timestamp: null,
          text: `"line ${number}" ${String.fromCharCode(97 + (number % 26)).repeat(30)}`
        }))
      }
      const read = { action: 'docker.getContainerLogs', params: { hostId: 'local', id: 'web' } }
      const { words } = await call('read', read, [...scopes, 'docker:read'])
      expect(words).toContain('"line 999"')
      expect(words).not.toContain('"line 949"')
      expect(words).toContain('[50 lines, the newest last. Older with after: 50, or use search.')
    })

    it('takes the machine of an action by its name, and never one of two with it', async () => {
      const all: ApiTokenScope[] = [...scopes, 'virtual-machines:read', 'virtual-machines:write']
      const { machines } = api.answers['GET /virtual-machines/machines'] as { machines: object[] }
      const host = { hostId: target.hostId, name: 'lab', kind: 'agent', state: 'connected', refreshedAt: null }
      api.answers[`POST /virtual-machines/hosts/${target.hostId}/machines/${target.uuid}/actions/start`] = {
        host: { ...host, available: true, stale: false },
        machine: machines[0]
      }
      const other = { ...machines[0], uuid: 'b0000000-0000-4000-8000-000000000002' }
      const start = { action: 'vm.start', machine, key: 'start' }
      expect((await call('manage', start, all)).words).toContain('name: debian')
      expect(api.changes.map(change => change.path)).toEqual([expect.stringContaining(target.uuid)])
      expect(recordAuditEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          details: expect.objectContaining({ action: 'vm.start', hostId: target.hostId, uuid: target.uuid })
        })
      )
      api.changes = []
      api.answers['GET /virtual-machines/machines'] = { hosts: [], machines: [...machines, other] }
      const refused = await call('manage', { ...start, key: 'again' }, all)
      expect(refused.words).toContain(`2 machines have this name. Send the id of the one you mean: ${targetId}, `)
      expect((await call('look', { machine }, all)).words).toContain('2 machines have this name')
      expect((await call('list_machines', {}, all)).words).toContain(`| ${targetId}`)
      expect(api.changes).toEqual([])
      await call('manage', { ...start, machine: targetId, key: 'id' }, all)
      expect(api.changes).toHaveLength(1)
    })

    it('loses data of a machine of another account only by its id', async () => {
      const all: ApiTokenScope[] = [...scopes, 'virtual-machines:read', 'virtual-machines:use']
      const { machines } = api.answers['GET /virtual-machines/machines'] as { machines: object[] }
      api.answers['GET /virtual-machines/machines'] = {
        hosts: [],
        machines: [{ ...machines[0], ownerUserId: 'somebody' }]
      }
      const deletion = { action: 'vm.deleteSnapshot', machine, params: { name: 'old' }, key: 'r' }
      const { words } = await call('manage_irreversibly', deletion, all)
      expect(words).toContain(`does not belong to your account. Send its id if you mean it: ${targetId}.`)
      expect(api.changes).toEqual([])
      const snapshot = `DELETE /virtual-machines/hosts/${target.hostId}/machines/${target.uuid}/snapshots/old`
      api.answers[snapshot] = new Response(null, { status: 204 })
      await call('manage_irreversibly', { ...deletion, machine: targetId }, all)
      expect(api.changes.map(({ path }) => path)).toEqual([snapshot])
    })

    it('sends to the new machine for the rest of it, and not to its template', async () => {
      const all: ApiTokenScope[] = [...scopes, 'virtual-machines:read', 'virtual-machines:write']
      const templateId = 'b0000000-0000-4000-8000-000000000002'
      const { machines } = api.answers['GET /virtual-machines/machines'] as { machines: object[] }
      const host = { hostId: target.hostId, name: 'lab', kind: 'agent', state: 'connected', refreshedAt: null }
      api.answers[`POST /virtual-machines/templates/${templateId}/machines`] = {
        host: { ...host, available: true, stale: false },
        machine: { ...machines[0], note: 'x'.repeat(1_500) },
        incomplete: []
      }
      const create = { action: 'vm.createFromTemplate', params: { id: templateId }, body: { start: false }, key: 'n' }
      const { words } = await call('manage', create, all)
      expect(words).toContain(`target: ${targetId}`)
      expect(words).toMatch(/note[^\n]*\. Read them with vm\.get\.\]$/)
    })

    it('takes the machine of a schedule by its name', async () => {
      const body = {
        name: 'Nightly',
        automationId: workflowId,
        target: machine,
        triggerConfig: { cronExpression: '0 2 * * *' }
      }
      await call('manage', { action: 'schedule.create', body, key: 'c' }, scopes)
      expect(api.changes[0]?.body).toMatchObject({ target })
    })

    it('runs what loses data only with the tool that says so', async () => {
      const { words, isError } = await call('manage', { ...remove, key: 'a' }, scopes)
      expect(words).toContain('manage_irreversibly')
      expect(isError).toBe(true)
      expect(api.changes).toEqual([])
      expect((await call('manage_irreversibly', { ...remove, key: 'a' }, scopes)).isError).toBeUndefined()
      expect(api.changes).toHaveLength(1)
    })

    it('changes something once for its key', async () => {
      const { actor, ...rest } = actorFor(scopes)
      const tool = tools.find(({ name }) => name === 'manage_irreversibly')!
      const ask = (input: object) => callTool(tool, tool.input.parse(input), { ...rest, actor }, 'request')
      const [first, second] = await Promise.all([ask({ ...remove, key: 'once' }), ask({ ...remove, key: 'once' })])
      expect(second).toEqual(first)
      expect(api.changes).toHaveLength(1)
      const other = await ask({ ...remove, params: { id: 'another' }, key: 'once' })
      expect(other.content[0]).toMatchObject({ text: expect.stringContaining('another request') })
      expect(api.changes).toHaveLength(1)
    })

    it('asks for the rule of what a field does besides', async () => {
      const all: ApiTokenScope[] = [...scopes, 'virtual-machines:write', 'apks:write']
      writeAccessRules({
        ...defaultAccessRules,
        assistantRules: { ...defaultAccessRules.assistantRules, 'vm.start': false }
      })
      const body = { name: 'web', start: true }
      const create = { action: 'vm.createFromTemplate', params: { id: 'template' }, body, key: 'c' }
      expect((await call('manage', create, all)).words).toContain('(vm.start)')
      expect(api.changes).toEqual([])
    })

    it('marks the actions that answer with the address of a webhook or for a file as secret', () => {
      const answers = namedActions.filter(({ op }) => {
        const fields = op.response instanceof z.ZodObject ? Object.keys(op.response.shape) : []
        return fields.includes('capability') || op.path.endsWith('-addresses')
      })
      expect(answers.length).toBeGreaterThan(4)
      expect(answers.filter(({ secret }) => !secret).map(({ name }) => name)).toEqual([])
    })

    it('gives an answer with a secret only once', async () => {
      const ask = () =>
        onceForKey({ tokenId: 'token', key: 'e', request: 'address', secret: true }, () =>
          Promise.resolve({ url: 'https://rebroid.test/ticket' })
        )
      expect(await ask()).toEqual({ url: 'https://rebroid.test/ticket' })
      expect(JSON.stringify(await ask())).not.toContain('ticket')
    })

    it('says which scope is missing and what is wrong with the body', async () => {
      const create = { action: 'schedule.create', body: { name: 'Nightly' }, key: 'b' }
      expect((await call('manage', create, assistant)).words).toContain('needs the scope workflows:write')
      expect((await call('manage', create, scopes)).words).toMatch(
        /The body is not valid\.\n- automationId: [^\n]* Takes /
      )
      expect((await call('read', { action: 'schedule.get' }, scopes)).words).toContain('takes these params: id')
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

    it('calls a tool within the one request', async () => {
      const step = { uses: 'mouse.click', with: { x: 0.5, y: 0.5 } }
      const { body } = await send('tools/call', { name: 'act', arguments: { machine, steps: [step] } })
      expect(body.result.content).toEqual([
        { type: 'text', text: expect.stringContaining('succeeded') },
        { type: 'image', data: 'cGljdHVyZQ==', mimeType: 'image/jpeg' }
      ])
    })

    it('refuses in plain HTTP who may not connect', async () => {
      expect(await send('tools/list', {}, ['runs:start'])).toMatchObject({ status: 403 })
      expect(await send('tools/list', {}, assistant, { authorization: 'Bearer nope' })).toMatchObject({ status: 401 })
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
