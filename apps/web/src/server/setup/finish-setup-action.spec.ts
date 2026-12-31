import { beforeEach, expect, it, vi } from 'vitest'
import { findSetupAdministrator } from '@/server/backups/setup-administrator'
import { containerWorkspacesClient } from '@/server/orchestrator/container-workspaces/client'
import { saveWorkspaceTemplateAction } from '@/server/orchestrator/container-workspaces/template-actions'
import { startImagePull } from '@/server/orchestrator/platform/image-pulls'
import { updateScheduledTaskAction } from '@/server/orchestrator/scheduled-tasks/actions'
import { orchestratorScheduledTasksClient } from '@/server/orchestrator/scheduled-tasks/client'
import { applyUsageSetupAction, updateFeatureFlagsAction } from '@/server/orchestrator/settings/actions'
import { orchestratorSettingsClient } from '@/server/orchestrator/settings/client'
import { saveRuntimeUiSettings } from '@/server/preferences/ui-settings-service'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { finishSetupAction } from './finish-setup-action'
import type { FinishSetupInput } from '@/shared/contracts/first-setup'

vi.mock('@/i18n/time-zone', () => ({ serverTimeZone: () => 'UTC' }))
vi.mock('@/server/orchestrator/applications/catalog-client', () => ({ orchestratorAppCatalogClient: {} }))
vi.mock('@/server/orchestrator/features', () => ({ loadFeatureFlags: vi.fn() }))
vi.mock('@/server/backups/setup-administrator', () => ({ findSetupAdministrator: vi.fn() }))
vi.mock('@/server/orchestrator/container-workspaces/caller', () => ({
  authorizeWorkspaceTemplates: () => Promise.resolve({ caller: { userId: 'admin', scope: 'all' } })
}))
vi.mock('@/server/orchestrator/container-workspaces/client', () => ({
  containerWorkspacesClient: { getCatalog: vi.fn() }
}))
vi.mock('@/server/orchestrator/container-workspaces/template-actions', () => ({ saveWorkspaceTemplateAction: vi.fn() }))
vi.mock('@/server/orchestrator/platform/image-pulls', () => ({ startImagePull: vi.fn() }))
vi.mock('@/server/orchestrator/platform/platform-audit', () => ({
  runAuditedDockerHostAction: ({ operation }: { operation: (adminId: string) => Promise<unknown> }) =>
    operation('admin')
}))
vi.mock('@/server/orchestrator/scheduled-tasks/actions', () => ({ updateScheduledTaskAction: vi.fn() }))
vi.mock('@/server/orchestrator/scheduled-tasks/client', () => ({ orchestratorScheduledTasksClient: { list: vi.fn() } }))
vi.mock('@/server/orchestrator/settings/actions', () => ({
  applyUsageSetupAction: vi.fn(),
  updateFeatureFlagsAction: vi.fn()
}))
vi.mock('@/server/orchestrator/settings/client', () => ({
  orchestratorSettingsClient: { getFeatures: vi.fn(), getSettings: vi.fn() }
}))
vi.mock('@/server/preferences/ui-settings-service', () => ({ saveRuntimeUiSettings: vi.fn() }))

const input: FinishSetupInput = {
  revision: 3,
  selection: ['android', 'docker', 'container-workspaces'],
  android: {
    renderDevice: '/dev/dri/renderD128',
    inactivityTimeoutSeconds: 3_600,
    downloadImage: true,
    connectPhones: true
  },
  containers: { images: ['firefox'] },
  checks: { releases: false, images: true }
}
const saved = actionOk({}) as never

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  vi.mocked(findSetupAdministrator).mockResolvedValue({ id: 'admin' } as never)
  vi.mocked(orchestratorScheduledTasksClient.list).mockResolvedValue([
    { id: 'release', predefinedKey: 'check-rebroid-release', enabled: true },
    { id: 'images', predefinedKey: 'check-image-updates', enabled: true },
    { id: 'own', predefinedKey: null, enabled: true }
  ] as never)
  vi.mocked(updateScheduledTaskAction).mockResolvedValue(saved)
  vi.mocked(applyUsageSetupAction).mockResolvedValue(saved)
  vi.mocked(updateFeatureFlagsAction).mockResolvedValue(saved)
  vi.mocked(saveWorkspaceTemplateAction).mockResolvedValue(saved)
  vi.mocked(orchestratorSettingsClient.getFeatures).mockResolvedValue({ revision: 4 } as never)
  vi.mocked(orchestratorSettingsClient.getSettings).mockResolvedValue({
    defaultContainerImage: 'redroid/redroid:16.0.0-latest'
  } as never)
  vi.mocked(containerWorkspacesClient.getCatalog).mockResolvedValue({
    images: [{ id: 'firefox', name: 'Firefox', defaults: { memoryMb: 4_096, cpus: 2 } }],
    limits: { maxMemoryMb: 16_384, maxCpus: 8 }
  } as never)
})

it('saves the settings before the choice, and starts the rest after it', async () => {
  await expect(finishSetupAction(input)).resolves.toMatchObject({ ok: true, data: { failed: [] } })

  expect(saveRuntimeUiSettings).toHaveBeenCalledExactlyOnceWith({
    androidRendering: { mode: 'host', renderDevice: '/dev/dri/renderD128' },
    defaultInactivityTimeoutSeconds: 3_600
  })
  // Only the check that changes is saved.
  expect(updateScheduledTaskAction).toHaveBeenCalledExactlyOnceWith({ id: 'release', input: { enabled: false } })
  expect(applyUsageSetupAction).toHaveBeenCalledExactlyOnceWith({ revision: 3, selection: input.selection })
  expect(updateFeatureFlagsAction).toHaveBeenCalledExactlyOnceWith({
    revision: 4,
    changes: [{ key: 'feature.external-devices', enabled: true }]
  })
  expect(startImagePull).toHaveBeenCalledExactlyOnceWith('local', 'redroid/redroid:16.0.0-latest', 'admin')
  expect(saveWorkspaceTemplateAction).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ id: null, name: 'Firefox' })
  )

  const [applied] = vi.mocked(applyUsageSetupAction).mock.invocationCallOrder
  expect(vi.mocked(saveRuntimeUiSettings).mock.invocationCallOrder[0]).toBeLessThan(applied)
  expect(vi.mocked(updateScheduledTaskAction).mock.invocationCallOrder[0]).toBeLessThan(applied)
  expect(vi.mocked(startImagePull).mock.invocationCallOrder[0]).toBeGreaterThan(applied)
})

it('starts nothing when the choice is refused', async () => {
  vi.mocked(applyUsageSetupAction).mockResolvedValue(actionError({ code: 'conflict', message: 'Changed meanwhile.' }))
  await expect(finishSetupAction(input)).resolves.toMatchObject({ ok: false })
  expect(updateFeatureFlagsAction).not.toHaveBeenCalled()
  expect(startImagePull).not.toHaveBeenCalled()
  expect(saveWorkspaceTemplateAction).not.toHaveBeenCalled()
})

it('names what failed after the setup and goes on with the rest', async () => {
  vi.mocked(startImagePull).mockRejectedValue(new Error('offline'))
  await expect(finishSetupAction(input)).resolves.toMatchObject({ ok: true, data: { failed: ['download'] } })
  expect(saveWorkspaceTemplateAction).toHaveBeenCalledOnce()
})

it('ignores the settings of a feature that is not chosen', async () => {
  await finishSetupAction({ ...input, selection: ['docker'] })
  expect(saveRuntimeUiSettings).not.toHaveBeenCalled()
  expect(startImagePull).not.toHaveBeenCalled()
  expect(saveWorkspaceTemplateAction).not.toHaveBeenCalled()
})

it('serves the initial administrator only', async () => {
  vi.mocked(findSetupAdministrator).mockResolvedValue(null)
  await expect(finishSetupAction(input)).resolves.toMatchObject({ ok: false })
  expect(orchestratorScheduledTasksClient.list).not.toHaveBeenCalled()
  expect(applyUsageSetupAction).not.toHaveBeenCalled()
})
