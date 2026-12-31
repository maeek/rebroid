import { beforeEach, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { orchestratorPlatformClient } from './client'
import { editPlatformContainerAction, readPlatformContainerSettingsAction } from './container-actions'

vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('../shared', () => ({ revalidateOrchestratorPages: vi.fn() }))
vi.mock('./client', () => ({
  orchestratorPlatformClient: {
    startContainerEdit: vi.fn(),
    copyContainer: vi.fn(),
    getContainerSettings: vi.fn()
  }
}))

const { startContainerEdit, getContainerSettings } = vi.mocked(orchestratorPlatformClient)
const container = { hostId: 'local', id: 'db' }
const changes = {
  env: { set: { PASSWORD: 'hunter2' }, remove: ['OLD'] },
  limits: { memoryBytes: null, nanoCpus: null }
}
const edit = { changes, acceptNewImage: false }

const consoleOutput: unknown[] = []

beforeEach(() => {
  vi.resetAllMocks()
  consoleOutput.length = 0
  vi.spyOn(console, 'error').mockImplementation((...line) => void consoleOutput.push(line))
  vi.mocked(requireAdmin).mockResolvedValue({ id: 'admin', username: 'admin' } as Awaited<
    ReturnType<typeof requireAdmin>
  >)
})

it('says why an edit was refused, and audits nothing', async () => {
  const message = 'This container is paused. Resume it first.'
  startContainerEdit.mockRejectedValue(
    new OrchestratorRequestError(message, 409, 'request-1', { code: 'docker_change_failed' })
  )
  await expect(editPlatformContainerAction({ ...container, ...edit })).resolves.toMatchObject({
    ok: false,
    error: { message }
  })
  expect(recordAuditEvent).not.toHaveBeenCalled()
  expect(consoleOutput.join()).not.toContain('hunter2')
})

it('shows settings to administrators only, and says when an agent is too old', async () => {
  getContainerSettings.mockRejectedValueOnce(
    new OrchestratorRequestError('Old.', 503, 'request-1', { code: 'agent_outdated' })
  )
  await expect(readPlatformContainerSettingsAction(container)).resolves.toMatchObject({
    ok: false,
    error: { messageKey: 'errors.orchestrator.agent_outdated' }
  })
  vi.mocked(requireAdmin).mockRejectedValueOnce(new Error('Forbidden'))
  await expect(readPlatformContainerSettingsAction(container)).resolves.toMatchObject({ ok: false })
  expect(getContainerSettings).toHaveBeenCalledTimes(1)
  expect(recordAuditEvent).not.toHaveBeenCalled()
})
