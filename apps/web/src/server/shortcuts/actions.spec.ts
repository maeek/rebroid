import { beforeEach, expect, it, vi } from 'vitest'
import { GET as optionsRoute } from '@/app/api/bff/shortcuts/options/route'
import { GET as listRoute } from '@/app/api/bff/shortcuts/route'
import { orchestratorAppCatalogClient } from '@/server/orchestrator/applications/catalog-client'
import { requireAutomationUser } from '@/server/orchestrator/automations/action-helpers'
import { executeShortcut, validateShortcutExecution } from '@/server/orchestrator/automations/shortcut-execution'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { remoteDesktopsClient } from '@/server/orchestrator/remote-desktops/client'
import { readFeatureManifest } from '@/server/orchestrator/settings/feature-manifest-cache'
import {
  deleteShortcuts,
  getShortcut,
  listShortcuts,
  saveMachineShortcut,
  saveShortcut
} from '@/server/persistence/workflow-shortcuts-repository'
import {
  deleteShortcutsAction,
  deleteWorkflowShortcutAction,
  runShortcutAction,
  saveMachineShortcutAction,
  saveShortcutAction
} from './actions'
import type { WorkflowShortcut } from '@/shared/contracts/workflow-shortcut'

vi.mock('@/server/orchestrator/current-user', () => ({ getCurrentUserContext: vi.fn() }))
vi.mock('@/server/orchestrator/applications/catalog-client', () => ({
  orchestratorAppCatalogClient: { listApplicationGallery: vi.fn() }
}))
vi.mock('@/server/orchestrator/remote-desktops/client', () => ({ remoteDesktopsClient: { list: vi.fn() } }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => Promise.resolve('shortcut-request') }))
vi.mock('@/server/orchestrator/settings/feature-manifest-cache', () => ({ readFeatureManifest: vi.fn() }))
vi.mock('@/server/orchestrator/automations/action-helpers', () => ({ requireAutomationUser: vi.fn() }))
vi.mock('@/server/orchestrator/automations/shortcut-execution', () => ({
  executeShortcut: vi.fn(),
  validateShortcutExecution: vi.fn()
}))
vi.mock('@/server/persistence/workflow-shortcuts-repository', () => ({
  deleteShortcuts: vi.fn(),
  saveMachineShortcut: vi.fn(),
  getShortcut: vi.fn(),
  saveShortcut: vi.fn(),
  listShortcuts: vi.fn()
}))

const saved = {
  id: '00000000-0000-4000-8000-000000000001',
  revision: 1,
  name: 'Shop card',
  automationId: 'workflow',
  presentation: 'stay-here',
  target: { kind: 'managed', targetDeviceId: 'app', startPolicy: 'start-if-needed', profile: { binding: 'current' } }
} as WorkflowShortcut

beforeEach(() => {
  vi.mocked(getCurrentUserContext, { partial: true }).mockResolvedValue({
    ownerUserId: 'owner',
    permissions: { 'automations:run': true }
  })
  vi.mocked(requireAutomationUser).mockResolvedValue({ ownerUserId: 'owner', permissions: {} } as never)
  vi.mocked(readFeatureManifest).mockResolvedValue({
    features: [{ key: 'feature.workflows', effective: true }]
  } as never)
  vi.mocked(listShortcuts).mockReturnValue([saved])
  vi.mocked(getShortcut).mockReturnValue(saved)
})

it('serves a scoped preview without resolving a target or allowing the client to choose an owner', async () => {
  const response = await listRoute(new Request('https://test/api/bff/shortcuts?scope=all&limit=3&owner=someone-else'))
  expect(response.status).toBe(200)
  expect(listShortcuts).toHaveBeenCalledWith('owner', 'all')
  expect(validateShortcutExecution).not.toHaveBeenCalled()
  expect(getCurrentUserContext).toHaveBeenCalledWith('api')
})

it('blocks operations while workflows are ineffective and rejects settings mixed with server-owned fields', async () => {
  expect(await saveShortcutAction(saved)).toMatchObject({ ok: false, error: { code: 'validation' } })
  expect(validateShortcutExecution).not.toHaveBeenCalled()
  vi.mocked(readFeatureManifest).mockResolvedValue({
    features: [{ key: 'feature.workflows', enabled: true, supported: true, effective: false }]
  } as never)
  expect(await runShortcutAction(saved.id, 1, saved.id)).toMatchObject({ ok: false, error: { code: 'not_found' } })
  expect(getShortcut).not.toHaveBeenCalled()
  expect(saveShortcut).not.toHaveBeenCalled()
})

it('reconstructs the launch from the exact stored revision and the authenticated account', async () => {
  const response = await runShortcutAction(saved.id, 1, saved.id)
  expect(response.ok).toBe(true)
  expect(getShortcut).toHaveBeenCalledWith('owner', { id: saved.id, revision: 1 })
  expect(executeShortcut).toHaveBeenCalledWith(
    expect.objectContaining({ ownerUserId: 'owner' }),
    saved,
    {
      shortcutId: saved.id,
      shortcutRevision: 1,
      invocationKey: saved.id
    },
    undefined
  )
})

it('saves a visible device for a signed-in non-runner with workflows disabled and rejects forged or hidden targets', async () => {
  const input = {
    kind: 'device' as const,
    name: 'My device',
    target: { kind: 'managed' as const, targetDeviceId: 'stock' }
  }
  vi.mocked(getCurrentUserContext, { partial: true }).mockResolvedValue({ ownerUserId: 'owner', permissions: {} })
  vi.mocked(readFeatureManifest, { partial: true, deep: true }).mockResolvedValue({
    features: [{ key: 'feature.android', effective: true }]
  })
  vi.mocked(orchestratorAppCatalogClient.listApplicationGallery, { partial: true, deep: true }).mockResolvedValue([
    { id: 'stock', ownerUserId: 'owner', name: 'Stockroom', status: 'stopped' },
    { id: 'other', ownerUserId: 'another', name: 'Private device', status: 'running' }
  ])
  expect(await saveMachineShortcutAction(input)).toMatchObject({ ok: true })
  expect(saveMachineShortcut).toHaveBeenCalledExactlyOnceWith('owner', input, 'Stockroom', undefined)
  expect(
    await saveMachineShortcutAction({ ...input, target: { ...input.target, targetDeviceId: 'other' } })
  ).toMatchObject({ ok: false, error: { code: 'not_found' } })
  expect(await saveMachineShortcutAction({ ...input, targetName: 'fake' } as typeof input)).toMatchObject({
    ok: false,
    error: { code: 'validation' }
  })
  expect(requireAutomationUser).not.toHaveBeenCalled()
  expect(validateShortcutExecution).not.toHaveBeenCalled()
})

it('allows removal of a personal device bookmark after its target disappears and rejects workflow execution and token deletion', async () => {
  const device = {
    kind: 'device',
    id: saved.id,
    revision: 1,
    target: { kind: 'managed', targetDeviceId: 'old' }
  } as const
  vi.mocked(getShortcut).mockReturnValue({
    ...device,
    schemaVersion: 1,
    name: 'Device',
    targetName: 'Device',
    createdAt: '',
    updatedAt: ''
  })
  expect(await runShortcutAction(saved.id, 1, saved.id)).toMatchObject({ ok: false, error: { code: 'not_found' } })
  expect(executeShortcut).not.toHaveBeenCalled()
  expect(await deleteWorkflowShortcutAction(saved.id, 1)).toMatchObject({ ok: false, error: { code: 'not_found' } })
  expect(deleteShortcuts).not.toHaveBeenCalled()
  expect(await deleteShortcutsAction([{ id: saved.id, revision: 1 }])).toMatchObject({ ok: true })
  expect(deleteShortcuts).toHaveBeenCalledWith('owner', [{ id: saved.id, revision: 1 }])
})

it('saves a shortcut to a machine of another kind, and does not call one gone that it could not check', async () => {
  const id = saved.id
  const input = { kind: 'device' as const, name: 'Office', target: { kind: 'remote-desktop' as const, id } }
  const permissions = { 'remote-desktops:view': true }
  vi.mocked(getCurrentUserContext, { partial: true }).mockResolvedValue({ ownerUserId: 'owner', permissions })
  vi.mocked(readFeatureManifest, { partial: true, deep: true }).mockResolvedValue({
    features: [{ key: 'feature.remote-desktops', effective: true }]
  })
  const desktop = { id, name: 'Office PC', protocol: 'rdp', host: 'office.test', port: 3389, color: 'blue' } as const
  vi.mocked(remoteDesktopsClient.list, { partial: true, deep: true }).mockResolvedValue({ remoteDesktops: [desktop] })
  expect(await saveMachineShortcutAction(input)).toMatchObject({ ok: true, data: { picture: { color: 'blue' } } })
  expect(saveMachineShortcut).toHaveBeenCalledExactlyOnceWith('owner', input, 'Office PC', undefined)
  expect(orchestratorAppCatalogClient.listApplicationGallery).not.toHaveBeenCalled()

  vi.mocked(remoteDesktopsClient.list).mockRejectedValue(new Error('unreachable'))
  expect(await saveMachineShortcutAction(input)).toMatchObject({ ok: false, error: { code: 'upstream_unavailable' } })
  vi.mocked(getCurrentUserContext, { partial: true }).mockResolvedValue({ ownerUserId: 'owner', permissions: {} })
  expect(await saveMachineShortcutAction(input)).toMatchObject({ ok: false, error: { code: 'not_found' } })
  expect(saveMachineShortcut).toHaveBeenCalledTimes(1)
})

it('serves slim machine picker options without consulting workflow permissions or projecting device internals', async () => {
  vi.mocked(getCurrentUserContext, { partial: true }).mockResolvedValue({ ownerUserId: 'owner', permissions: {} })
  vi.mocked(readFeatureManifest).mockRejectedValue(new Error('offline'))
  vi.mocked(orchestratorAppCatalogClient.listApplicationGallery, { partial: true, deep: true }).mockResolvedValue([
    { id: 'stock', ownerUserId: 'owner', name: 'Shop phone', status: 'stopped', apkPackageName: 'com.example.shop' }
  ])
  const response = await optionsRoute(
    new Request('https://test/api/bff/shortcuts/options?kind=machine&scope=managed&owner=elsewhere')
  )
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({
    ok: true,
    requestId: 'shortcut-request',
    data: {
      machines: [{ target: { kind: 'managed', targetDeviceId: 'stock' }, name: 'Shop phone', picture: { icon: null } }],
      unread: []
    }
  })
  expect(orchestratorAppCatalogClient.listApplicationGallery).toHaveBeenCalledWith('owner')
  expect(requireAutomationUser).not.toHaveBeenCalled()
  const invalid = await optionsRoute(new Request('https://test/api/bff/shortcuts/options?kind=unknown'))
  expect(invalid.status).toBe(400)
})

it('keeps the name of a container and not which one was picked, and checks the machine a shortcut had', async () => {
  const administrator = { ownerUserId: 'owner', isPlatformAdmin: true, permissions: {} }
  vi.mocked(requireAutomationUser).mockResolvedValue(administrator as never)
  const input = {
    name: 'Restart',
    automationId: 'workflow',
    presentation: 'stay-here' as const,
    target: { kind: 'container' as const, name: 'web', id: 'f'.repeat(64) }
  }
  vi.mocked(validateShortcutExecution).mockResolvedValue({ targetName: 'web', workflowName: 'Restart' })
  expect(await saveShortcutAction(input)).toMatchObject({ ok: true })
  expect(validateShortcutExecution).toHaveBeenCalledWith(expect.anything(), input)
  expect(vi.mocked(saveShortcut).mock.calls[0][1]).toEqual({ ...input, target: { kind: 'container', name: 'web' } })

  vi.mocked(saveShortcut).mockClear()
  const { id, revision, ...onDevice } = saved
  vi.mocked(getShortcut).mockReturnValue({ ...saved, target: { kind: 'virtual-machine', hostId: 'lab', uuid: id } })
  vi.mocked(requireAutomationUser).mockResolvedValue({ ...administrator, tokenId: 'token', scopes: [] } as never)
  expect(await saveShortcutAction(onDevice, { id, revision })).toMatchObject({
    ok: false,
    error: { code: 'forbidden' }
  })
  expect(saveShortcut).not.toHaveBeenCalled()
})
