import { describe, expect, it, vi } from 'vitest'
import { reauthorizeApiToken } from '@/server/auth/api-tokens'
import { orchestratorScheduledTasksClient } from '@/server/orchestrator/scheduled-tasks/client'
import { orchestratorSettingsClient } from '@/server/orchestrator/settings/client'
import { previewFeature } from '@/shared/testing/preview-features'
import { platformOperations } from './platform'
import type { ScheduledTask } from '@/shared/contracts/scheduled-task'

vi.mock('@/server/auth/api-tokens', () => ({ reauthorizeApiToken: vi.fn() }))
vi.mock('@/server/orchestrator/scheduled-tasks/client', () => ({
  orchestratorScheduledTasksClient: {
    get: vi.fn(),
    list: vi.fn(),
    create: vi.fn(),
    runNow: vi.fn(),
    update: vi.fn(),
    remove: vi.fn()
  }
}))
vi.mock('@/server/orchestrator/settings/client', () => ({
  orchestratorSettingsClient: {
    getFeatures: vi.fn(),
    updateFeatures: vi.fn(),
    getSettings: vi.fn(),
    updateSettings: vi.fn(),
    listAiProviders: vi.fn(),
    updateAiProvider: vi.fn()
  }
}))

const actor = {
  tokenId: 'token',
  ownerUserId: 'admin',
  isPlatformAdmin: true,
  permissions: [],
  quotas: {},
  scopes: []
} as unknown as ReturnType<typeof reauthorizeApiToken>
const url = new URL('https://example.test/api/public/v1/platform')
const context = { actor, params: { id: 'saved' }, url, request: new Request(url), requestId: 'reference' }
const task: ScheduledTask = {
  id: 'saved',
  name: 'Daily',
  actionType: 'clean_workflow_history',
  cronExpression: '1 4 * * *',
  enabled: true,
  kind: 'custom',
  predefinedKey: null,
  payload: { retentionDays: 3 },
  lastStatus: 'failed',
  lastError: 'internal runtime error',
  createdAt: '2026-01-01',
  updatedAt: '2026-01-01',
  lastRunAt: null,
  nextRunAt: null
}
const getOperation = (method: string, path: string) =>
  platformOperations.find(op => op.method === method && op.path === path)!

describe('platform public operations', () => {
  it('answers every promised field of a feature, on reading and on changing it', async () => {
    const manifest = { revision: 3, features: [previewFeature('feature.ocr', 'automations', 'Reads text.')] }
    vi.mocked(orchestratorSettingsClient.getFeatures).mockResolvedValue(manifest)
    vi.mocked(orchestratorSettingsClient.updateFeatures).mockResolvedValue(manifest)
    const answer = {
      revision: 3,
      features: [
        {
          key: 'feature.ocr',
          description: 'Reads text.',
          owner: 'automations',
          revision: 1,
          control: 'runtime',
          mutable: true,
          enabled: true,
          supported: true,
          effective: true,
          syncStatus: 'applied',
          disablePolicy: 'block_new',
          lifecycle: 'permanent',
          dependencies: [],
          conflicts: [],
          removalCondition: null
        }
      ]
    }
    const path = '/platform/features'
    expect(await getOperation('GET', path).execute(context, undefined)).toEqual(answer)
    vi.mocked(reauthorizeApiToken).mockReturnValueOnce(actor)
    const change = { revision: 3, changes: [{ key: 'feature.ocr', enabled: true }] }
    expect(await getOperation('PATCH', path).execute(context, change)).toEqual(answer)
  })

  it('projects runtime defaults and rejects private transport settings', async () => {
    vi.mocked(orchestratorSettingsClient.getSettings).mockResolvedValue({
      ...{ services: { firewall: { endpoint: 'private' } } },
      defaultInactivityTimeoutSeconds: 16,
      maxApkUploadSizeMb: 128,
      removeRuntimeOnStop: false
    } as Awaited<ReturnType<typeof orchestratorSettingsClient.getSettings>>)
    const path = '/platform/settings/applications'
    expect(await getOperation('GET', path).execute(context, undefined)).toEqual({
      defaultInactivityTimeoutSeconds: 16,
      maxApkUploadSizeMb: 128,
      removeRuntimeOnStop: false
    })
    await expect(getOperation('PATCH', path).execute(context, { services: {} })).rejects.toThrow('documented input')
    await expect(
      getOperation('GET', path).execute({ ...context, actor: { ...actor, isPlatformAdmin: false } }, undefined)
    ).rejects.toThrow('Administrator')
    expect(orchestratorSettingsClient.updateSettings).not.toHaveBeenCalled()
  })

  it('returns public AI provider metadata without connection details or system prompts', async () => {
    const source = {
      id: 'local',
      label: 'Local',
      kind: 'ollama' as const,
      protocol: 'ollama-native-chat' as const,
      serverFlavor: 'ollama' as const,
      enabled: true,
      baseUrl: 'private endpoint',
      apiKey: 'private key',
      models: [
        {
          id: 'm',
          label: 'Model',
          roles: [],
          defaultFor: [],
          enabled: true,
          settings: { systemPrompt: 'private prompt' }
        }
      ]
    }
    vi.mocked(orchestratorSettingsClient.listAiProviders).mockResolvedValue([source])
    const result = await getOperation('GET', '/platform/ai-providers').execute(context, undefined)
    expect(JSON.stringify(result)).not.toContain('private')
    expect(result).toMatchObject([{ id: 'local', models: [{ id: 'm', label: 'Model' }] }])
    await expect(
      getOperation('PATCH', '/platform/ai-providers/{id}').execute(context, { baseUrl: 'new endpoint' })
    ).rejects.toThrow('documented input')
  })

  it('filters Docker maintenance and strips error details', async () => {
    const dockerTask: ScheduledTask = { ...task, actionType: 'prune_networks' }
    vi.mocked(orchestratorScheduledTasksClient.list).mockResolvedValue([dockerTask, task])
    const list = await getOperation('GET', '/platform/maintenance').execute(context, undefined)
    expect(list).toHaveLength(1)
    expect(JSON.stringify(list)).not.toContain('internal runtime')
    vi.mocked(orchestratorScheduledTasksClient.get).mockResolvedValue(dockerTask)
    await expect(getOperation('POST', '/platform/maintenance/{id}/run').execute(context, undefined)).rejects.toThrow(
      'not found'
    )
    expect(orchestratorScheduledTasksClient.runNow).not.toHaveBeenCalled()
    await expect(
      getOperation('POST', '/platform/maintenance').execute(context, {
        name: 'cleanup',
        actionType: 'prune_all',
        cronExpression: '1 1 * * *'
      })
    ).rejects.toThrow('documented input')
    expect(orchestratorScheduledTasksClient.create).not.toHaveBeenCalled()
  })

  it('passes the approved action through the service mutation and checks live administrator access', async () => {
    vi.mocked(orchestratorScheduledTasksClient.get).mockResolvedValue(task)
    vi.mocked(orchestratorScheduledTasksClient.update).mockResolvedValue(task)
    vi.mocked(reauthorizeApiToken).mockReturnValue(actor)
    const patch = getOperation('PATCH', '/platform/maintenance/{id}')
    await patch.execute(context, { enabled: false })
    expect(orchestratorScheduledTasksClient.update).toHaveBeenCalledWith(
      'saved',
      { enabled: false },
      'clean_workflow_history'
    )
    vi.mocked(reauthorizeApiToken).mockImplementationOnce(() => {
      throw Error('revoked')
    })
    await expect(patch.execute(context, { enabled: true })).rejects.toThrow('revoked')
    expect(orchestratorScheduledTasksClient.update).toHaveBeenCalledTimes(1)
  })
})
