import { NextRequest } from 'next/server'
import { expect, it, vi } from 'vitest'
import { orchestratorAutomationsClient } from '@/server/orchestrator/automations/client'
import { openWorkflowDraft } from '@/server/orchestrator/automations/workflow-draft'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { allPermissionIds } from '@/shared/permissions/permissions'
import { POST } from './route'
import type { TargetCapability } from '@rebroid/core/automation/target-capabilities'

vi.mock('next/headers', () => ({ headers: () => Promise.resolve(new Headers()) }))
vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('@/server/orchestrator/automations/workflow-draft', () => ({ openWorkflowDraft: vi.fn() }))
vi.mock('@/server/orchestrator/automations/client', () => ({
  orchestratorAutomationsClient: { listCommands: vi.fn() }
}))

const command = (uses: string, needs: TargetCapability[]) => ({
  uses,
  needs,
  requiredPermissions: [],
  administratorOnly: false
})

const draft = (input: object) =>
  POST(
    new NextRequest('https://example.test/api/automations/draft-yaml/stream', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prompt: 'Start it', ...input })
    })
  )

it('drafts for the requested type with the steps the account may run there', async () => {
  vi.mocked(getCurrentUserContext, { partial: true }).mockResolvedValue({
    ownerUserId: 'owner',
    isPlatformAdmin: false,
    permissions: {
      'automations:manage': true,
      'automations:run-ai': true,
      'applications:control-viewer': true,
      'virtual-machines:view': true,
      'virtual-machines:start': true
    }
  })
  vi.mocked(orchestratorAutomationsClient.listCommands, { partial: true, deep: true }).mockResolvedValue([
    command('android.tap', ['android']),
    command('android.pullFile', ['files']),
    command('machine.start', ['start']),
    command('machine.forceOff', ['stop']),
    command('debug.log', [])
  ])
  vi.mocked(openWorkflowDraft).mockResolvedValue(new ReadableStream())
  const sent = () => vi.mocked(openWorkflowDraft).mock.lastCall?.[1]

  expect((await draft({ machineType: 'virtual-machine' })).status).toBe(200)
  expect(sent()).toMatchObject({ machineType: 'virtual-machine', allowedTools: ['machine.start', 'debug.log'] })
  await draft({})
  expect(sent()).toMatchObject({ machineType: 'android', allowedTools: ['android.tap', 'debug.log'] })
  expect(openWorkflowDraft).toHaveBeenCalledTimes(2)
})

it('drafts for containers for an administrator at the keyboard only', async () => {
  const permissions = Object.fromEntries(allPermissionIds.map(id => [id, true]))
  const signIn = (isPlatformAdmin: boolean, tokenId?: string) =>
    vi
      .mocked(getCurrentUserContext, { partial: true })
      .mockResolvedValue({ ownerUserId: 'owner', isPlatformAdmin, permissions, tokenId })
  vi.mocked(orchestratorAutomationsClient.listCommands, { partial: true, deep: true }).mockResolvedValue([
    command('android.tap', ['android']),
    command('container.exec', ['exec'])
  ])
  vi.mocked(openWorkflowDraft).mockReset().mockResolvedValue(new ReadableStream())
  signIn(false)
  expect((await draft({ machineType: 'docker' })).status).toBe(403)
  signIn(true, 'token')
  expect((await draft({ machineType: 'docker' })).status).toBe(403)
  expect(openWorkflowDraft).not.toHaveBeenCalled()
  signIn(true)
  expect((await draft({ machineType: 'docker' })).status).toBe(200)
  expect(vi.mocked(openWorkflowDraft).mock.lastCall?.[1]).toMatchObject({
    machineType: 'docker',
    allowedTools: ['container.exec']
  })
})
