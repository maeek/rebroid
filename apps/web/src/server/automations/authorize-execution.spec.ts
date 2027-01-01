import { beforeEach, describe, expect, it, vi } from 'vitest'
import { userService } from '@/server/auth/user'
import { orchestratorAppCatalogClient as apps } from '@/server/orchestrator/applications/catalog-client'
import {
  listCommandsFor,
  listEditorSteps,
  listPermittedAutomationCommands,
  listPermittedDefaultAiCapabilities
} from '@/server/orchestrator/automations/action-helpers'
import { orchestratorAutomationsClient as workflows } from '@/server/orchestrator/automations/client'
import { assertDefinitionPermissions } from '@/server/orchestrator/automations/definition-permissions'
import { externalDeviceClient } from '@/server/orchestrator/external-devices/client'
import { readAccessRules } from '@/server/persistence/access-rules-repository'
import { readOwnAssistantLimits } from '@/server/persistence/own-assistant-limits-repository'
import { defaultAccessRules } from '@/shared/model/settings/access-rules'
import { unlimitedOwnAssistants } from '@/shared/model/settings/own-assistant-limits'
import { allPermissionIds, defaultUserPermissions } from '@/shared/permissions/permissions'
import { executionAuthorizationInput } from './authorization-input'
import { authorizeAutomationExecution } from './authorize-execution'
import type { AutomationDefinition } from '@rebroid/core/automation/definition'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'
vi.mock('@/server/persistence/access-rules-repository', () => ({ readAccessRules: vi.fn() }))
vi.mock('@/server/persistence/own-assistant-limits-repository', () => ({ readOwnAssistantLimits: vi.fn() }))
vi.mock('@/server/auth/user', () => ({ userService: { getUserById: vi.fn() } }))
vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('@/server/orchestrator/applications/catalog-client', () => ({
  orchestratorAppCatalogClient: { getApplication: vi.fn() }
}))
vi.mock('@/server/orchestrator/external-devices/client', () => ({
  externalDeviceClient: { get: vi.fn(), attachment: vi.fn() }
}))
vi.mock('@/server/orchestrator/automations/client', () => ({
  orchestratorAutomationsClient: { listCommands: vi.fn() }
}))
const machine = (type: WorkflowMachineType) => ({ key: 'machine', type, required: true as const })
const input = {
  ownerUserId: 'user',
  targetDeviceId: 'app',
  operation: 'attach',
  definition: {
    spec: { inputs: [machine('android')], steps: [{ uses: 'flow.wait', with: {} }] }
  }
} as Parameters<typeof authorizeAutomationExecution>[0]
const account = {
  id: 'user',
  isPlatformAdmin: false,
  disabled: false,
  passwordChangeRequired: false,
  effectivePermissions: { 'automations:run': true },
  effectiveQuotas: { maxOpenApps: 1 }
}
describe('execution authorization', () => {
  beforeEach(() => {
    vi.mocked(readAccessRules).mockReturnValue(defaultAccessRules)
    vi.mocked(userService.getUserById).mockResolvedValue(account as never)
    vi.mocked(apps.getApplication).mockResolvedValue({
      id: 'app',
      ownerUserId: 'user',
      status: { currentStatus: 'running' }
    } as never)
    vi.mocked(workflows.listCommands).mockResolvedValue([
      { uses: 'flow.wait', requiredPermissions: ['automations:run'], needs: [] }
    ] as never)
  })
  it.each([null, { ...account, disabled: true }, { ...account, passwordChangeRequired: true }])(
    'denies missing or disabled accounts and required password changes',
    async value => {
      vi.mocked(userService.getUserById).mockResolvedValue(value as never)
      await expect(authorizeAutomationExecution(input)).rejects.toThrow()
      expect(apps.getApplication).not.toHaveBeenCalled()
    }
  )
  it('lets a workflow connect only a device whose owner may enroll, use and allowed it', async () => {
    const connect = { ...input, targetDeviceId: 'phone', operation: 'connect' as const }
    const owner = {
      ...account,
      effectivePermissions: {
        'automations:run': true,
        'devices:enroll-external': true,
        'devices:use-external': true
      },
      effectiveQuotas: { maxOpenApps: 2, maxSessionSeconds: 600 }
    }
    vi.mocked(userService.getUserById).mockResolvedValue(owner as never)
    vi.mocked(workflows.listCommands).mockResolvedValue([
      { uses: 'flow.wait', requiredPermissions: ['automations:run'], needs: [] }
    ] as never)
    const device = { id: 'phone', ownerUserId: 'user', unattendedConnect: true }
    vi.mocked(externalDeviceClient.get).mockResolvedValue(device as never)
    await expect(authorizeAutomationExecution(connect)).resolves.toMatchObject({
      maxOpenApps: 2,
      maxSessionSeconds: 600,
      canUseInternet: false
    })
    expect(apps.getApplication).not.toHaveBeenCalled()

    vi.mocked(externalDeviceClient.get).mockResolvedValue({ ...device, unattendedConnect: false } as never)
    await expect(authorizeAutomationExecution(connect)).rejects.toMatchObject({ code: 'forbidden' })
    await expect(authorizeAutomationExecution({ ...connect, command: 'adb.shell' })).rejects.toMatchObject({
      code: 'forbidden'
    })
    vi.mocked(userService.getUserById).mockResolvedValue({
      ...owner,
      effectivePermissions: { 'automations:run': true, 'devices:use-external': true }
    } as never)
    await expect(authorizeAutomationExecution(connect)).rejects.toMatchObject({ code: 'forbidden' })
  })
  it('starts a device or connects a phone for an assistant only while the rules allow it', async () => {
    vi.mocked(userService.getUserById).mockResolvedValue({
      ...account,
      effectivePermissions: Object.fromEntries(allPermissionIds.map(id => [id, true]))
    } as never)
    const { assistantRules } = defaultAccessRules
    vi.mocked(readAccessRules).mockReturnValue({
      ...defaultAccessRules,
      assistantRules: { ...assistantRules, 'android.power': false, 'phones.connect': false }
    })
    const ask = (operation: 'start' | 'connect') =>
      authorizeAutomationExecution({ ...input, operation, assistant: true })
    await expect(ask('start')).rejects.toThrow('start or stop Android devices')
    await expect(ask('connect')).rejects.toThrow('connect or disconnect phones')
    await expect(authorizeAutomationExecution({ ...input, assistant: true })).resolves.toMatchObject({ maxOpenApps: 1 })
  })
  it('rechecks revoked command permissions', async () => {
    vi.mocked(workflows.listCommands).mockResolvedValue([
      { uses: 'flow.wait', requiredPermissions: ['automations:run-adb-shell'], needs: [] }
    ] as never)
    await expect(authorizeAutomationExecution(input)).rejects.toThrow()
  })
  it('authorizes omitted AI defaults against current group permissions and denies explicit restricted tools', async () => {
    vi.mocked(userService.getUserById).mockResolvedValue({
      ...account,
      effectivePermissions: defaultUserPermissions
    } as never)
    vi.mocked(workflows.listCommands).mockResolvedValue([
      { uses: 'ai.run', requiredPermissions: ['automations:run-ai'], needs: ['screen', 'ai'] },
      { uses: 'flow.wait', requiredPermissions: ['automations:run'], needs: [] },
      { uses: 'android.getSetting', requiredPermissions: ['automations:run-adb-shell'], needs: ['shell'] },
      { uses: 'clipboard.read', requiredPermissions: ['unknown:permission'], needs: ['clipboard'] }
    ] as never)
    const withAiStep = (options: Record<string, unknown>) => ({
      ...input,
      definition: {
        ...input.definition,
        spec: {
          inputs: [machine('android')],
          steps: [{ id: 'ai', uses: 'ai.run', with: { prompt: 'Wait', ...options } }]
        }
      }
    })

    await expect(authorizeAutomationExecution(withAiStep({}))).resolves.toMatchObject({
      defaultAiCapabilities: ['flow.wait']
    })
    for (const capabilities of [['android.getSetting'], ['clipboard.read'], ['android.unknown']]) {
      await expect(authorizeAutomationExecution(withAiStep({ capabilities }))).rejects.toThrow()
    }
    await expect(authorizeAutomationExecution(withAiStep({ rawShellPolicy: 'allowlisted' }))).rejects.toThrow()
    await expect(authorizeAutomationExecution(withAiStep({ capabilities: [] }))).resolves.not.toHaveProperty(
      'defaultAiCapabilities'
    )
  })
  it.each([{ visionProviderId: 'openai' }, { visionModelId: 'gpt' }, { visionModelId: { $input: 'model' } }])(
    'requires the AI permission for a vision step with %j',
    async overrides => {
      vi.mocked(workflows.listCommands).mockResolvedValue([
        { uses: 'vision.locate', requiredPermissions: ['automations:run'], needs: ['screen', 'ai'] }
      ] as never)
      const locate = (options: Record<string, unknown>) => ({
        ...input,
        definition: {
          ...input.definition,
          spec: {
            inputs: [machine('android')],
            steps: [
              {
                id: 'repeat',
                type: 'repeat',
                steps: [{ id: 'find', uses: 'vision.locate', with: { query: 'OK', ...options } }]
              }
            ]
          }
        } as never
      })
      const withPermissions = (effectivePermissions: Record<string, boolean>) =>
        vi.mocked(userService.getUserById).mockResolvedValue({ ...account, effectivePermissions } as never)

      const looks = { ...account.effectivePermissions, 'applications:capture-screenshot': true }
      withPermissions({ ...looks, 'automations:run-ai': false })
      await expect(authorizeAutomationExecution(locate(overrides))).rejects.toMatchObject({
        refusal: { uses: 'vision.locate', permission: 'automations:run-ai' }
      })
      await expect(authorizeAutomationExecution(locate({}))).resolves.toBeDefined()

      withPermissions({ ...looks, 'automations:run-ai': true })
      await expect(authorizeAutomationExecution(locate(overrides))).resolves.toBeDefined()
    }
  )
  it('limits administrator-only shell commands and raw AI shell to administrators', async () => {
    const shellAccount = {
      ...account,
      effectivePermissions: {
        ...account.effectivePermissions,
        'applications:capture-screenshot': true,
        'automations:run-ai': true,
        'automations:run-adb-shell': true
      }
    }
    vi.mocked(userService.getUserById).mockResolvedValue(shellAccount as never)
    vi.mocked(workflows.listCommands).mockResolvedValue([
      {
        uses: 'ai.run',
        requiredPermissions: ['automations:run-ai'],
        needs: ['screen', 'ai'],
        administratorOnly: false
      },
      { uses: 'flow.wait', requiredPermissions: ['automations:run'], needs: [], administratorOnly: false },
      {
        uses: 'android.adbShell',
        requiredPermissions: ['automations:run-adb-shell'],
        needs: ['shell'],
        administratorOnly: true
      }
    ] as never)
    const withSteps = (steps: AutomationDefinition['spec']['steps']) => ({
      ...input,
      definition: {
        ...input.definition,
        spec: { inputs: [machine('android')], steps }
      }
    })
    const shellStep = withSteps([{ id: 'shell', uses: 'android.adbShell', with: { command: 'id' } }])
    const rawShellStep = withSteps([
      { id: 'ai', uses: 'ai.run', with: { prompt: 'Check', capabilities: [], rawShellPolicy: 'allowlisted' } }
    ])

    await expect(authorizeAutomationExecution(shellStep)).rejects.toThrow('administrators')
    await expect(authorizeAutomationExecution(rawShellStep)).rejects.toThrow('administrators')
    const user = { ownerUserId: 'user', isPlatformAdmin: false, permissions: shellAccount.effectivePermissions }
    expect((await listPermittedAutomationCommands(user)).map(command => command.uses)).not.toContain('android.adbShell')

    vi.mocked(userService.getUserById).mockResolvedValue({ ...shellAccount, isPlatformAdmin: true } as never)
    await expect(authorizeAutomationExecution(shellStep)).resolves.toMatchObject({ maxOpenApps: 1 })
    await expect(authorizeAutomationExecution(rawShellStep)).resolves.toMatchObject({ maxOpenApps: 1 })
  })
  it('denies foreign targets', async () => {
    vi.mocked(apps.getApplication).mockResolvedValue({
      ownerUserId: 'other',
      status: { currentStatus: 'running' }
    } as never)
    await expect(authorizeAutomationExecution(input)).rejects.toThrow()
  })
  it('requires application start permission even if the catalog now shows a running target', async () => {
    vi.mocked(apps.getApplication).mockResolvedValue({
      id: 'app',
      ownerUserId: 'user',
      status: { currentStatus: 'running' },
      runtime: { resources: { memoryLimitMb: 128, cpuLimitCpus: 1 }, inactivityTimeoutSeconds: 60 }
    } as never)
    await expect(authorizeAutomationExecution({ ...input, operation: 'start' })).rejects.toThrow()
  })
  describe('on a managed device', () => {
    const run = ['automations:run']
    const network = [...run, 'automations:manage-network']
    const commands = [
      { uses: 'flow.wait', requiredPermissions: run, needs: [] },
      { uses: 'ai.run', requiredPermissions: ['automations:run-ai'], needs: ['screen', 'ai'] },
      { uses: 'screen.capture', requiredPermissions: run, needs: ['screen'] },
      { uses: 'vision.locate', requiredPermissions: run, needs: ['screen', 'ai'] },
      { uses: 'screen.typeText', requiredPermissions: run, needs: ['text'] },
      { uses: 'clipboard.read', requiredPermissions: run, needs: ['clipboard'] },
      { uses: 'android.pullFile', requiredPermissions: run, needs: ['files'] },
      { uses: 'android.deleteFile', requiredPermissions: run, needs: ['manage-files'] },
      { uses: 'android.stopPackage', requiredPermissions: run, needs: ['android-apps'] },
      { uses: 'android.network.allowCidr', requiredPermissions: network, needs: ['network'] }
    ]
    const signIn = (...permissions: string[]) => {
      vi.mocked(workflows.listCommands).mockResolvedValue(commands as never)
      const effectivePermissions = Object.fromEntries([...run, ...permissions].map(id => [id, true]))
      vi.mocked(userService.getUserById).mockResolvedValue({ ...account, effectivePermissions } as never)
      return { isPlatformAdmin: false, permissions: effectivePermissions } as never
    }
    const authorize = (uses: string, fields: object = {}) =>
      authorizeAutomationExecution({
        ...input,
        definition: {
          spec: { inputs: [machine('android')], steps: [{ id: 'step', uses, with: {} }] }
        } as never,
        ...fields
      })

    it.each([
      ['screen.capture', ['applications:capture-screenshot']],
      ['screen.typeText', ['applications:control-viewer']],
      ['clipboard.read', ['applications:sync-clipboard']],
      ['android.pullFile', ['applications:transfer-files']],
      ['android.deleteFile', ['applications:transfer-files', 'applications:manage-files']],
      ['android.stopPackage', ['applications:control-viewer']],
      ['android.network.allowCidr', ['applications:configure-egress', 'automations:manage-network']]
    ])('needs for %s what the device page asks for, and names what is missing', async (uses, needed) => {
      signIn(...needed)
      await expect(authorize(uses, { command: uses })).resolves.toMatchObject({ maxOpenApps: 1 })
      for (const permission of needed) {
        signIn(...allPermissionIds.filter(id => id !== permission))
        const refused = { code: 'forbidden', status: 403, refusal: { uses, permission } }
        await expect(authorize(uses)).rejects.toMatchObject(refused)
        // The definition of an AI agent does not name the tools that it got by default.
        await expect(authorize('flow.wait', { command: uses })).rejects.toMatchObject(refused)
      }
    })
    it('gives the AI agent only the tools that the account may use itself', async () => {
      const user = signIn('automations:run-ai', 'applications:capture-screenshot')
      await expect(authorize('ai.run')).resolves.toMatchObject({
        defaultAiCapabilities: ['flow.wait', 'vision.locate']
      })
      expect(await listPermittedDefaultAiCapabilities(user, 'device')).toEqual(['flow.wait', 'vision.locate'])
      signIn('automations:run-ai', 'applications:control-viewer')
      await expect(authorize('ai.run')).rejects.toMatchObject({
        refusal: { uses: 'ai.run', permission: 'applications:capture-screenshot' }
      })
    })
    it('tells the editor which steps the account may not use, and why', async () => {
      const user = signIn('applications:transfer-files', 'applications:capture-screenshot')
      const { commands: offered, refused } = await listEditorSteps(user)
      expect(offered.map(({ uses }) => uses)).toEqual([
        'flow.wait',
        'screen.capture',
        'vision.locate',
        'android.pullFile'
      ])
      expect(refused).toContainEqual({
        uses: 'android.deleteFile',
        kind: 'device',
        missing: ['applications:manage-files']
      })
      expect(refused.map(({ uses }) => uses)).not.toContain('android.pullFile')
    })
  })
  describe('on a connected device', () => {
    const run = ['automations:run']
    const commands = [
      { uses: 'flow.wait', requiredPermissions: run, needs: [] },
      { uses: 'screen.capture', requiredPermissions: run, needs: ['screen'] },
      { uses: 'screen.tap', requiredPermissions: run, needs: ['pointer'] },
      { uses: 'clipboard.read', requiredPermissions: run, needs: ['clipboard'] },
      { uses: 'android.key', requiredPermissions: run, needs: ['android'] },
      { uses: 'android.pullFile', requiredPermissions: run, needs: ['files'] },
      { uses: 'android.adbShell', requiredPermissions: run, needs: ['shell'] },
      { uses: 'android.rotateDisplay', requiredPermissions: run, needs: ['android-system'] }
    ]
    const signIn = (...permissions: string[]) => {
      vi.mocked(workflows.listCommands).mockResolvedValue(commands as never)
      const effectivePermissions = Object.fromEntries([...run, ...permissions].map(id => [id, true]))
      vi.mocked(userService.getUserById).mockResolvedValue({ ...account, effectivePermissions } as never)
      return { isPlatformAdmin: false, permissions: effectivePermissions } as never
    }
    const authorize = (uses: string, command?: string) =>
      authorizeAutomationExecution({
        ...input,
        attachmentId: 'attachment',
        command,
        definition: {
          spec: { inputs: [machine('android')], steps: [{ id: 'step', uses, with: {} }] }
        } as never
      })

    it.each([
      ['screen.capture', 'applications:capture-screenshot'],
      ['screen.tap', 'applications:control-viewer'],
      ['android.key', 'applications:control-viewer'],
      ['clipboard.read', 'applications:sync-clipboard'],
      ['android.pullFile', 'applications:transfer-files'],
      ['android.adbShell', 'automations:run-adb-shell']
    ])('needs the permission that %s uses there', async (uses, permission) => {
      signIn('devices:use-external', permission)
      await expect(authorize(uses, uses)).resolves.toMatchObject({ canUseInternet: false })
      const refusal = {
        code: 'forbidden',
        refusal: { uses, permission }
      }
      signIn('devices:use-external')
      await expect(authorize(uses)).rejects.toMatchObject(refusal)
      await expect(authorize('flow.wait', uses)).rejects.toMatchObject(refusal)
      signIn(permission)
      await expect(authorize(uses)).rejects.toMatchObject({ code: 'forbidden' })
    })
    it.each(['android.rotateDisplay', 'android.retired'])('refuses %s, whatever the account may do', async uses => {
      signIn(...allPermissionIds)
      await expect(authorize(uses)).rejects.toMatchObject({
        code: 'validation',
        message: `Step "step" uses "${uses}", which this external device does not support.`
      })
    })
  })
  describe('on a virtual machine', () => {
    const run = ['automations:run']
    const commands = [
      { uses: 'machine.start', requiredPermissions: run, needs: ['start'] },
      { uses: 'machine.shutdown', requiredPermissions: run, needs: ['stop'] },
      { uses: 'machine.restart', requiredPermissions: run, needs: ['restart'] },
      { uses: 'machine.waitForState', requiredPermissions: run, needs: ['state'] },
      { uses: 'machine.pause', requiredPermissions: run, needs: ['pause'] },
      { uses: 'machine.resume', requiredPermissions: run, needs: ['resume'] },
      { uses: 'machine.reset', requiredPermissions: run, needs: ['reset'] },
      { uses: 'machine.revertSnapshot', requiredPermissions: run, needs: ['snapshots'] },
      { uses: 'debug.log', requiredPermissions: run, needs: [] },
      { uses: 'android.key', requiredPermissions: run, needs: ['android'] }
    ]
    const withPermissions = (...permissions: string[]) => {
      vi.mocked(workflows.listCommands).mockResolvedValue(commands as never)
      const effectivePermissions = Object.fromEntries([...run, ...permissions].map(id => [id, true]))
      vi.mocked(userService.getUserById).mockResolvedValue({ ...account, effectivePermissions } as never)
      return { isPlatformAdmin: false, permissions: effectivePermissions } as never
    }
    const authorize = (uses: string[], fields: object = {}) =>
      authorizeAutomationExecution({
        ownerUserId: 'user',
        operation: 'attach',
        target: { kind: 'virtual-machine', hostId: 'local', uuid: 'uuid' },
        definition: {
          spec: {
            inputs: [machine('virtual-machine')],
            steps: uses.map(name => ({ id: name, uses: name, with: {} }))
          }
        } as never,
        ...fields
      })

    it.each([
      ['machine.start', 'virtual-machines:start'],
      ['machine.shutdown', 'virtual-machines:stop'],
      ['machine.restart', 'virtual-machines:restart'],
      ['machine.pause', 'virtual-machines:stop'],
      ['machine.resume', 'virtual-machines:start'],
      ['machine.reset', 'virtual-machines:restart'],
      ['machine.revertSnapshot', 'virtual-machines:manage-snapshots'],
      ['machine.waitForState', 'virtual-machines:view']
    ])('needs the permission for %s, and no device', async (uses, permission) => {
      withPermissions('virtual-machines:view', permission)
      vi.mocked(apps.getApplication).mockClear()
      await expect(authorize([uses, 'debug.log'])).resolves.toMatchObject({ canUseInternet: false })
      expect(apps.getApplication).not.toHaveBeenCalled()

      withPermissions(...(permission === 'virtual-machines:view' ? [] : ['virtual-machines:view']))
      await expect(authorize([uses, 'debug.log'])).rejects.toMatchObject({ code: 'forbidden' })
    })
    it('needs to see virtual machines, whatever the steps do', async () => {
      withPermissions('virtual-machines:start')
      await expect(authorize([])).rejects.toMatchObject({ code: 'forbidden' })
      await expect(authorize(['machine.start'])).rejects.toMatchObject({ code: 'forbidden' })
    })
    it('refuses steps for Android and the options of a device', async () => {
      withPermissions('virtual-machines:view', 'virtual-machines:start')
      await expect(authorize(['android.key'])).rejects.toThrow('"android.key" cannot run on a virtual machine')
      for (const fields of [{ operation: 'start' }, { attachmentId: 'attachment' }, { profileName: 'work' }])
        await expect(authorize(['machine.start'], fields)).rejects.toMatchObject({ code: 'forbidden' })
    })
    it('offers a step in the editor to an account that may use it on some kind, and drafts for devices only', async () => {
      const names = async (user: never) => (await listPermittedAutomationCommands(user)).map(command => command.uses)
      expect(await names(withPermissions())).toEqual(['debug.log'])
      expect(await names(withPermissions('applications:control-viewer'))).toEqual(['debug.log', 'android.key'])

      const user = withPermissions('virtual-machines:view', 'virtual-machines:stop', 'applications:control-viewer')
      expect(await names(user)).toEqual([
        'machine.shutdown',
        'machine.waitForState',
        'machine.pause',
        'debug.log',
        'android.key'
      ])
      expect((await listCommandsFor(user, 'device')).map(command => command.uses)).toEqual(['debug.log', 'android.key'])
    })
    const checking = (user: never, type: WorkflowMachineType, uses: string, target?: 'device' | 'external-device') =>
      assertDefinitionPermissions(
        user,
        { spec: { inputs: [machine(type)], steps: [{ id: 's', uses, with: {} }] } } as never,
        target
      )
    it('refuses a workflow for virtual machines on every device, whatever its steps are', async () => {
      const user = withPermissions('virtual-machines:view')
      const refused = 'This workflow is for virtual machines and cannot run on a device.'
      for (const target of ['device', 'external-device'] as const)
        await expect(checking(user, 'virtual-machine', 'debug.log', target)).rejects.toThrow(refused)
      const definition = { spec: { inputs: [machine('virtual-machine')], steps: [] } } as never
      await expect(authorizeAutomationExecution({ ...input, definition })).rejects.toThrow(refused)
      const android = { spec: { inputs: [machine('android')], steps: [] } } as never
      await expect(authorize([], { definition: android })).rejects.toThrow(
        'This workflow is for Android and cannot run on a virtual machine.'
      )
    })
  })
  describe('on a container workspace', () => {
    const groupIds = ['g1']
    const signIn = (...permissions: string[]) =>
      vi.mocked(userService.getUserById).mockResolvedValue({
        ...account,
        groupIds,
        effectivePermissions: Object.fromEntries(['automations:run', ...permissions].map(id => [id, true])),
        effectiveQuotas: { maxOpenApps: 2 }
      } as never)
    const authorize = (fields: object = {}, type: WorkflowMachineType = 'container-workspace') =>
      authorizeAutomationExecution({
        ownerUserId: 'user',
        target: { kind: 'container-workspace', id: 'w1' },
        operation: 'attach',
        definition: { spec: { inputs: [machine(type)], steps: [] } },
        ...fields
      } as never)

    it('lets an account that sees them run on one, and passes on its limit', async () => {
      signIn('container-workspaces:view')
      await expect(authorize()).resolves.toEqual({ maxOpenApps: 2, canUseInternet: false })
      expect(apps.getApplication).not.toHaveBeenCalled()
      signIn()
      await expect(authorize()).rejects.toMatchObject({ code: 'forbidden' })
    })
    it('starts one only for an account that may, with the groups that decide its templates', async () => {
      signIn('container-workspaces:view')
      await expect(authorize({ operation: 'start' })).rejects.toMatchObject({ code: 'forbidden' })
      signIn('container-workspaces:view', 'container-workspaces:operate')
      await expect(authorize({ operation: 'start' })).resolves.toEqual({
        maxOpenApps: 2,
        canUseInternet: false,
        groupIds
      })
    })
    it('refuses the options of a device and a workflow of another type', async () => {
      signIn('container-workspaces:view', 'container-workspaces:operate')
      for (const fields of [{ operation: 'connect' }, { attachmentId: 'attachment' }, { profileName: 'work' }])
        await expect(authorize(fields)).rejects.toMatchObject({ code: 'forbidden' })
      await expect(authorize({}, 'virtual-machine')).rejects.toThrow('cannot run on')
    })
  })
  describe('on a container', () => {
    const permissions = Object.fromEntries(allPermissionIds.map(id => [id, true]))
    const signIn = (isPlatformAdmin: boolean) =>
      vi
        .mocked(userService.getUserById)
        .mockResolvedValue({ ...account, isPlatformAdmin, effectivePermissions: permissions } as never)
    const authorize = (steps: object[], fields: object = {}) =>
      authorizeAutomationExecution({
        ownerUserId: 'user',
        operation: 'attach',
        target: { kind: 'container', name: 'db' },
        definition: { spec: { inputs: [machine('docker')], steps } } as never,
        ...fields
      })
    const command = { id: 'dump', uses: 'container.exec', with: { command: ['id'] } }

    beforeEach(() => {
      vi.mocked(workflows.listCommands).mockResolvedValue([
        { uses: 'container.exec', requiredPermissions: ['automations:run'], needs: ['exec'] },
        { uses: 'android.key', requiredPermissions: [], needs: ['android'] }
      ] as never)
    })
    it('refuses webhooks and the options of a device, also to an administrator', async () => {
      signIn(true)
      for (const fields of [
        { webhook: true },
        { operation: 'start' },
        { operation: 'connect' },
        { attachmentId: 'attachment' },
        { profileName: 'work' }
      ])
        await expect(authorize([command], fields)).rejects.toMatchObject({ code: 'forbidden' })
      await expect(authorize([{ id: 'key', uses: 'android.key', with: {} }])).rejects.toThrow(
        '"android.key" cannot run on a Docker container'
      )
    })
    it('takes an API token with the scope only while the administrator allows it', async () => {
      signIn(true)
      const token = { tokenId: 'token', scopes: ['runs:start', 'containers:use'] }
      await expect(authorize([command], { token })).rejects.toThrow(
        'The administrator does not let API tokens use Docker containers.'
      )
      vi.mocked(readAccessRules).mockReturnValue({ ...defaultAccessRules, dockerContainers: true })
      await expect(authorize([command], { token })).resolves.toMatchObject({ canUseInternet: false })
      await expect(authorize([command], { token: { ...token, scopes: ['runs:start'] } })).rejects.toThrow(
        'This token needs the scope containers:use.'
      )
      signIn(false)
      await expect(authorize([command], { token })).rejects.toThrow('Only administrators')
    })
    it('holds a run that an assistant started to what its owner allows now', async () => {
      signIn(true)
      const { assistantRules } = unlimitedOwnAssistants
      vi.mocked(readAccessRules).mockReturnValue({ ...defaultAccessRules, assistantRules, shell: 'any' })
      const token = { tokenId: 'token', scopes: ['machines:control', 'machines:shell', 'containers:use'] }
      await expect(authorize([command], { token })).resolves.toMatchObject({ canUseInternet: false })
      vi.mocked(readOwnAssistantLimits).mockReturnValueOnce({
        shell: 'any',
        assistantRules: { ...assistantRules, 'docker.read': false }
      })
      await expect(authorize([command], { token })).rejects.toThrow('Your own limits')
      expect(readOwnAssistantLimits).toHaveBeenLastCalledWith('user')
    })
    it('holds a schedule or webhook that an assistant wrote to the rules too, although no token comes with it', async () => {
      signIn(true)
      await expect(authorize([command])).resolves.toMatchObject({ canUseInternet: false })
      await expect(authorize([command], { assistant: true })).rejects.toThrow('The administrator does not let')
      const { assistantRules } = unlimitedOwnAssistants
      vi.mocked(readAccessRules).mockReturnValue({ ...defaultAccessRules, assistantRules, shell: 'any' })
      await expect(authorize([command], { assistant: true })).resolves.toMatchObject({ canUseInternet: false })
      vi.mocked(readOwnAssistantLimits).mockReturnValue({ assistantRules, shell: 'off' })
      await expect(authorize([command], { assistant: true })).rejects.toThrow('Your own limits turn shell commands off')
      vi.mocked(readOwnAssistantLimits).mockReturnValue(null)
      const token = { tokenId: 'token', scopes: ['machines:control', 'containers:use'] }
      await expect(authorize([command], { assistant: true, token })).rejects.toThrow('machines:shell')
    })
    it('refuses a workflow of another type', async () => {
      signIn(true)
      const definition = { spec: { inputs: [machine('android')], steps: [] } }
      await expect(authorize([], { definition })).rejects.toThrow(
        'This workflow is for Android and cannot run on a Docker container.'
      )
    })
    it.each([
      [{ kind: 'container', name: 'db' }, true],
      [{ kind: 'container', name: 'db', id: 'c'.repeat(64) }, true],
      [{ kind: 'container', name: '../db' }, false],
      [{ kind: 'container', name: 'db', hostId: 'lab' }, false],
      [{ kind: 'device', id: 'app' }, false]
    ])('takes the target %o: %s', (target, valid) => {
      const request = { ownerUserId: 'user', operation: 'attach', definition: { spec: {} }, target, assistant: true }
      expect(executionAuthorizationInput.safeParse(request).success).toBe(valid)
      expect(executionAuthorizationInput.safeParse({ ...request, targetDeviceId: 'app' }).success).toBe(false)
    })
  })
  it('lets a workflow run without a machine, and leaves what it manages to the request of each step', async () => {
    const steps = [
      { id: 'wait', uses: 'flow.wait', with: {} },
      { id: 'backup', uses: 'rebroid.backup.create', with: {} }
    ]
    const request = { ownerUserId: 'user', operation: 'attach' as const, definition: { spec: { steps } } as never }
    expect(executionAuthorizationInput.safeParse(request).success).toBe(true)
    await expect(authorizeAutomationExecution(request)).resolves.toMatchObject({ canUseInternet: false })
    expect(apps.getApplication).not.toHaveBeenCalled()
    await expect(authorizeAutomationExecution({ ...request, operation: 'start' })).rejects.toThrow('without a machine')
    await expect(authorizeAutomationExecution({ ...request, definition: input.definition })).rejects.toThrow(
      'choose one'
    )
  })
  it('checks permission when the profile was explicitly selected', async () => {
    await expect(authorizeAutomationExecution({ ...input, profileMode: 'persistent' })).rejects.toThrow('profiles')
  })
})
