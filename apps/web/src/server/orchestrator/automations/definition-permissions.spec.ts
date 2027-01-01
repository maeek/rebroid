import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readAccessRules } from '@/server/persistence/access-rules-repository'
import { defaultAccessRules } from '@/shared/model/settings/access-rules'
import { unlimitedOwnAssistants } from '@/shared/model/settings/own-assistant-limits'
import { accountContext } from '@/test/orchestrator-fixtures'
import { OrchestratorRequestError } from '../request'
import { orchestratorAutomationsClient as workflows } from './client'
import { assertDefinitionPermissions, checkPlannedWorkflow, checkWorkflowYaml } from './definition-permissions'
import { listWorkflowCommands } from './workflow-steps'
import type { AutomationDefinitionStep, WorkflowInputDeclaration } from '@rebroid/core/automation/definition'

vi.mock('@/server/persistence/access-rules-repository', () => ({ readAccessRules: vi.fn() }))
vi.mock('@/server/persistence/own-assistant-limits-repository', () => ({
  readOwnAssistantLimits: () => unlimitedOwnAssistants
}))
vi.mock('./client', () => ({
  orchestratorAutomationsClient: { get: vi.fn(), listCommands: vi.fn(), validateYaml: vi.fn() }
}))
vi.mock('../features', () => ({ loadFeatureFlags: () => Promise.resolve(null), requireFeature: vi.fn() }))

type User = Parameters<typeof assertDefinitionPermissions>[0]

const administrator: User = accountContext({ isPlatformAdmin: true })
const person: User = accountContext()
const without = (...lost: string[]): User => ({
  ...person,
  permissions: { ...person.permissions, ...Object.fromEntries(lost.map(id => [id, false])) }
})
const android: WorkflowInputDeclaration = { key: 'machine', type: 'android', required: true }
const volume = { id: 'data', hostId: 'local' }
const removeVolume = (named: unknown, id = 'remove') => ({
  id,
  uses: 'rebroid.docker.removeVolume',
  with: { volume: named }
})
const backup = { id: 'backup', uses: 'rebroid.backup.create', with: { includeUploads: false } }
const definition = (steps: unknown[], inputs: WorkflowInputDeclaration[] = []) =>
  ({
    apiVersion: 'rebroid.io/automation/v3',
    kind: 'Workflow',
    metadata: { name: 'Nightly' },
    spec: { inputs, steps: steps as AutomationDefinitionStep[] }
  }) as Parameters<typeof assertDefinitionPermissions>[1]

const problemsOf = async (user: User, steps: unknown[], inputs?: WorkflowInputDeclaration[]) => {
  vi.mocked(workflows.validateYaml).mockResolvedValue({
    valid: true,
    errors: [],
    definition: definition(steps, inputs)
  } as never)
  return (await checkWorkflowYaml(user, 'yaml')).problems
}

beforeEach(() => {
  vi.mocked(readAccessRules).mockReturnValue(defaultAccessRules)
  vi.mocked(workflows.listCommands).mockResolvedValue([
    { uses: 'control.wait', needs: [], requiredPermissions: [], administratorOnly: false },
    { uses: 'android.tap', needs: ['pointer'], requiredPermissions: [], administratorOnly: false }
  ] as never)
})

describe('what keeps a workflow from being saved', () => {
  it('is said at every step and field at once', async () => {
    const found = await problemsOf(
      without('virtual-machines:delete', 'applications:control-viewer'),
      [
        { id: 'tap', uses: 'android.tap', with: {} },
        { id: 'image', uses: 'rebroid.docker.pullImage', with: {} },
        { id: 'gone', uses: 'rebroid.vm.explode', with: {} },
        { id: 'again', uses: 'workflow.run', with: {} }
      ],
      [android]
    )
    expect(found.map(({ stepId, field }) => [stepId, field])).toEqual([
      ['tap', null],
      ['image', null],
      ...found.filter(({ stepId, field }) => stepId === 'image' && field).map(({ stepId, field }) => [stepId, field]),
      ['gone', null]
    ])
    expect(found[0].message).toContain('applications:control-viewer is missing')
    expect(found[1].message).toBe('Only administrators can use "rebroid.docker.pullImage".')
    expect(found.at(-1)?.message).toBe('This release cannot do "rebroid.vm.explode".')
  })

  it('leaves out a value that is only known when the step runs, and names a wrong one that is written', async () => {
    const step = (name: unknown, role: unknown) => ({
      id: 'group',
      uses: 'rebroid.group.create',
      with: { name, permissions: role }
    })
    const bound = { $ref: { source: 'stepOutput', stepId: 'before', outputKey: 'name' } }
    expect((await problemsOf(administrator, [step(bound, 5)])).map(({ field }) => field)).toEqual(['permissions'])
    expect((await problemsOf(administrator, [step('', {})])).map(({ field }) => field)).toContain('name')
  })

  it('is a step that needs a machine where there is none', async () => {
    expect(await problemsOf(person, [{ id: 'tap', uses: 'android.tap', with: {} }])).toMatchObject([
      { stepId: 'tap', message: expect.stringContaining('needs a machine') }
    ])
    expect(await problemsOf(person, [{ id: 'wait', uses: 'control.wait', with: {} }])).toEqual([])
  })

  it('checks a step in a block on the machines of the block', async () => {
    const block = (machineType: string, startIfNeeded?: true) => ({
      id: 'all',
      type: 'machines',
      machineType,
      on: [],
      ...(startIfNeeded && { startIfNeeded }),
      steps: [{ id: 'tap', uses: 'android.tap', with: {} }]
    })
    expect(await problemsOf(person, [block('android')])).toEqual([])
    expect(await problemsOf(without('applications:start'), [block('android', true)])).toMatchObject([
      { stepId: 'all', field: 'on' }
    ])
    // What is wrong with the machines is said once.
    expect(await problemsOf(person, [block('docker')])).toMatchObject([
      { stepId: 'all', message: 'Only administrators can use workflows for Docker containers.' }
    ])
  })

  it('is a scope that the token lacks, for every step', async () => {
    const token = (...scopes: string[]) => ({ ...administrator, tokenId: 'token', scopes }) as User
    expect(
      await problemsOf(token('workflows:write'), [backup, { id: 'child', uses: 'workflow.run', with: {} }])
    ).toMatchObject([
      { stepId: 'backup', message: expect.stringContaining('This token needs the scope') },
      { stepId: 'child', message: 'This token needs the scope runs:start.' }
    ])
  })

  it('is a rule for assistants, also for a workflow that one wrote', async () => {
    const closed = { ...defaultAccessRules.assistantRules, 'admin.backup': false, 'workflow.run': false }
    vi.mocked(readAccessRules).mockReturnValue({ ...defaultAccessRules, assistantRules: closed })
    const steps = [backup, { id: 'child', uses: 'workflow.run', with: {} }]
    expect(await problemsOf(administrator, steps)).toEqual([])
    expect((await problemsOf({ ...administrator, assistant: true }, steps)).map(({ stepId }) => stepId)).toEqual([
      'backup',
      'child'
    ])
  })
})

describe('a workflow that another one runs', () => {
  const token = { ...administrator, tokenId: 'token', scopes: ['workflows:write', 'runs:start'] } as User
  const run = (workflow: unknown) => ({ id: 'child', uses: 'workflow.run', with: { workflow } })
  const saved = (stored: Record<string, unknown[]>) =>
    vi
      .mocked(workflows.get)
      .mockImplementation((_, id) =>
        stored[id]
          ? Promise.resolve({ id, name: id, definition: definition(stored[id]) } as never)
          : Promise.reject(new OrchestratorRequestError('Not found.', 404))
      )

  // A schedule or a person starts it with every right of the account, and not with the scopes of the token.
  it('does nothing that the token which saves it may not do, however deep it is', async () => {
    saved({ nightly: [run({ id: 'deep' })], deep: [backup, run({ id: 'nightly' })], harmless: [] })
    expect(await problemsOf(token, [run({ id: 'nightly' })])).toMatchObject([
      { stepId: 'child', field: 'workflow', message: expect.stringContaining('This token needs the scope') }
    ])
    expect(await problemsOf(token, [run({ id: 'harmless' }), { ...run({ id: 'deleted' }), id: 'gone' }])).toEqual([])
    const later = { $ref: { source: 'stepOutput', stepId: 'before', outputKey: 'item' } }
    expect(await problemsOf(token, [run(later)])).toMatchObject([{ message: 'A token has to name the workflow here.' }])
    expect(await problemsOf(administrator, [run({ id: 'nightly' }), { ...run(later), id: 'any' }])).toEqual([])
  })

  it('gets its machine and its inputs, which everybody is told when they save', async () => {
    vi.mocked(workflows.get).mockImplementation((_, id) =>
      Promise.resolve({
        id,
        name: id,
        configuredSecrets: ['saved'],
        definition: definition(
          [],
          id === 'alone'
            ? []
            : [
                { key: 'machine', type: 'virtual-machine', required: true },
                { key: 'branch', type: 'text', required: true },
                { key: 'mode', type: 'text', required: true, default: 'fast' },
                { key: 'saved', type: 'secret', required: true },
                { key: 'password', type: 'secret', required: true }
              ]
        )
      } as never)
    )
    const machine = { kind: 'virtual-machine', hostId: 'lab', uuid: 'a0000000-0000-4000-8000-000000000001' }
    const problems = async (id: string, given: object) =>
      (
        await problemsOf(
          person,
          [{ id: 'child', uses: 'workflow.run', with: { workflow: { id }, ...given } }],
          [android, { key: 'token', type: 'secret' }]
        )
      ).map(({ field }) => field)
    const inputs = { branch: 'main', password: { $input: 'token' } }

    expect(await problems('tests', { machine, inputs })).toEqual([])
    expect(await problems('tests', {})).toEqual(['machine', 'inputs.branch', 'inputs.password'])
    expect(await problems('tests', { machine: { $ref: { source: 'runContext', key: 'target' } }, inputs })).toEqual([
      'machine'
    ])
    expect(await problems('tests', { machine, inputs: { ...inputs, old: '1' } })).toEqual(['inputs.old'])
    expect(await problems('tests', { machine, inputs: { ...inputs, branch: { $input: 'token' } } })).toEqual([
      'inputs.branch'
    ])
    expect(await problems('alone', { machine })).toEqual(['machine'])
    // What another workflow needs can change until the run, which then fails.
    await expect(assertDefinitionPermissions(person, definition([run({ id: 'tests' })]), null)).resolves.toBe(undefined)
  })

  it('keeps an assistant from planning what a person wrote for themselves', async () => {
    saved({ nightly: [backup] })
    const closed = { ...defaultAccessRules.assistantRules, 'admin.backup': false }
    vi.mocked(readAccessRules).mockReturnValue({ ...defaultAccessRules, assistantRules: closed })
    const plan = assertDefinitionPermissions(
      { ...administrator, assistant: true },
      definition([run({ id: 'nightly' })]),
      null,
      { trigger: 'schedule' }
    )
    await expect(plan).rejects.toThrow('"nightly": The administrator does not let AI assistants')
  })
})

describe('a schedule of a person whose workflow is known only when it runs', () => {
  const later = { $ref: { source: 'stepOutput', stepId: 'before', outputKey: 'item' } }
  const child = { id: 'child', uses: 'workflow.run', with: { workflow: later } }
  const plan = (user: User, ofPerson: boolean) =>
    assertDefinitionPermissions(user, definition([child]), null, { trigger: 'schedule', ofPerson })

  it('is turned on by a person and not by an assistant', async () => {
    const assistant: User = { ...administrator, assistant: true }
    await expect(plan(assistant, true)).rejects.toMatchObject({
      status: 403,
      message: expect.stringContaining('known only during the run')
    })
    await expect(plan(administrator, true)).resolves.toBe(undefined)
    // The runs of what an assistant wrote are held to its rules, and so is every workflow that they run.
    await expect(plan(assistant, false)).resolves.toBe(undefined)
  })
})

describe('what starts a workflow later', () => {
  const plan = (trigger: 'schedule' | 'webhook', ...steps: unknown[]) =>
    assertDefinitionPermissions(administrator, definition(steps), null, { trigger })

  it('keeps to the limits for schedules, which by hand do not count', async () => {
    await expect(assertDefinitionPermissions(administrator, definition([removeVolume(volume)]), null)).resolves.toBe(
      undefined
    )
    await expect(plan('schedule', removeVolume(volume))).rejects.toThrow('Automations → Schedules → Limits')
    const open = { ...defaultAccessRules.scheduleRules, 'docker.removeData': true }
    vi.mocked(readAccessRules).mockReturnValue({ ...defaultAccessRules, scheduleRules: open })
    await expect(plan('schedule', removeVolume(volume))).resolves.toBe(undefined)
  })

  it('are told before somebody plans the workflow, with the name of the step', async () => {
    const planned = {
      definition: definition([{ ...removeVolume(volume), name: 'Remove data' }]),
      changedByAssistant: false
    }
    expect((await checkPlannedWorkflow(administrator, planned as never, 'schedule')).problems).toMatchObject([
      { step: 'Remove data', message: expect.stringContaining('Schedules → Limits') as string }
    ])
  })

  it('never lets a webhook do what an administrator does, run another workflow or reach a Docker container', async () => {
    await expect(plan('webhook', backup)).rejects.toThrow('can never')
    await expect(plan('webhook', { id: 'child', uses: 'workflow.run', with: {} })).rejects.toThrow('another workflow')
    await expect(
      plan('webhook', { id: 'all', type: 'machines', machineType: 'docker', on: [], steps: [] })
    ).rejects.toThrow('can never use Docker containers')
  })

  it('lets a webhook only lose an object that the author named or the run created', async () => {
    const remove = (named: unknown) => ({
      id: 'remove',
      uses: 'rebroid.vm.delete',
      with: { machine: named, disks: 'own' }
    })
    const from = (stepId: string, outputKey: string) => ({ $ref: { source: 'stepOutput', stepId, outputKey } })
    const machine = { kind: 'virtual-machine', hostId: 'lab', uuid: 'a0000000-0000-4000-8000-000000000001' }
    const unseen = async (...steps: unknown[]) => {
      const { message } = await plan('webhook', ...steps).then(
        () => ({ message: '' }),
        (error: Error) => error
      )
      return message.includes('Name its object here')
    }
    const loop = (items: unknown) => ({
      id: 'each',
      type: 'repeat',
      maxIterations: 9,
      forEach: { items },
      steps: [remove(from('each', 'item'))]
    })
    const create = {
      id: 'create',
      uses: 'rebroid.vm.createFromTemplate',
      with: { template: { id: 'base' }, start: true }
    }
    await expect(plan('webhook', remove(machine))).resolves.toBe(undefined)
    expect(await unseen(loop([machine]))).toBe(false)
    expect(await unseen(loop({ source: 'stepOutput', stepId: 'list', outputKey: 'items' }))).toBe(true)
    expect(await unseen(remove(from('list', 'machine')))).toBe(true)
    await expect(plan('webhook', create, remove(from('create', 'machine')))).resolves.toBe(undefined)
  })

  it('never lets the sender of a webhook choose what a step loses inside an object', async () => {
    const machine = { kind: 'android-device', id: 'phone' }
    const deleteFile = (path: unknown) => ({
      id: 'remove',
      uses: 'rebroid.android.deleteFile',
      with: { machine, path }
    })
    const list = (path: unknown) => ({ id: 'list', uses: 'rebroid.android.listFiles', with: { machine, path } })
    const each = (...steps: unknown[]) => ({
      id: 'each',
      type: 'repeat',
      maxIterations: 9,
      forEach: { items: { source: 'stepOutput', stepId: 'list', outputKey: 'files' } },
      steps
    })
    const itemPath = { $ref: { source: 'stepOutput', stepId: 'each', outputKey: 'item.path' } }
    const delivered = (...steps: unknown[]) =>
      assertDefinitionPermissions(administrator, definition(steps), null, { trigger: 'webhook', delivered: ['file'] })
    const refused = 'path: the sender of the webhook decides this value'
    await expect(delivered(deleteFile({ $input: 'file' }))).rejects.toThrow(refused)
    await expect(delivered(deleteFile({ $text: '/data/{inputs.file}' }))).rejects.toThrow(refused)
    await expect(delivered(list({ $input: 'file' }), each(deleteFile(itemPath)))).rejects.toThrow(refused)
    await expect(delivered(list('/data/old'), each(deleteFile(itemPath)))).resolves.toBe(undefined)
    await expect(delivered(deleteFile({ $input: 'typed' }))).resolves.toBe(undefined)
  })
})

describe('what a run is checked for before its steps', () => {
  it('leaves the management steps out, so that a lost right does not stop the clean-up', async () => {
    const mixed = definition([backup, { id: 'wait', uses: 'control.wait', with: {} }])
    await expect(assertDefinitionPermissions(person, mixed, null)).rejects.toThrow('Only administrators')
    await expect(assertDefinitionPermissions(person, mixed, null, { withoutManagement: true })).resolves.toBe(undefined)
  })

  it('refuses a workflow for a machine without one, and the other way around', async () => {
    const wait = { id: 'wait', uses: 'control.wait', with: {} }
    await expect(assertDefinitionPermissions(person, definition([wait], [android]), null)).rejects.toThrow('choose one')
    await expect(assertDefinitionPermissions(person, definition([wait]), 'device')).rejects.toThrow('without a machine')
  })
})

describe('the steps that the editor offers', () => {
  it('are all there, each with the reason why the account cannot use it', async () => {
    const commands = new Map((await listWorkflowCommands(without('automations:run'))).map(item => [item.uses, item]))
    expect(commands.get('control.wait')?.unavailable).toBeUndefined()
    expect(commands.get('workflow.run')?.unavailable).toEqual({ reason: 'permission', detail: 'automations:run' })
    expect(commands.get('rebroid.backup.create')).toMatchObject({
      unavailable: { reason: 'administrator' },
      management: { rule: 'admin.backup' },
      needs: []
    })
    // Without the list of features nothing of a feature can be used.
    expect(commands.get('rebroid.vm.delete')).toMatchObject({
      losesData: true,
      unavailable: { reason: 'feature', detail: 'feature.virtual-machines' }
    })
  })
})
