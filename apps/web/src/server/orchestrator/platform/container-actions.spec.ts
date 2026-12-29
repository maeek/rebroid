import { beforeEach, expect, it, vi } from 'vitest'
import { recordAuditEvent } from '@/server/audit/events'
import { requireAdmin } from '@/server/auth/authorization'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { orchestratorPlatformClient } from './client'
import {
  copyPlatformContainerAction,
  editPlatformContainerAction,
  readPlatformContainerSettingsAction,
  setContainerAutomaticUpdateAction
} from './container-actions'

vi.mock('@/server/audit/events', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('../shared', () => ({ revalidateOrchestratorPages: vi.fn() }))
vi.mock('./client', () => ({
  orchestratorPlatformClient: {
    startContainerEdit: vi.fn(),
    copyContainer: vi.fn(),
    getContainerSettings: vi.fn(),
    setContainerAutomaticUpdate: vi.fn()
  }
}))

const { startContainerEdit, copyContainer, getContainerSettings, setContainerAutomaticUpdate } =
  vi.mocked(orchestratorPlatformClient)
const container = { hostId: 'local', id: 'db' }
const changes = {
  env: { set: { PASSWORD: 'hunter2' }, remove: ['OLD'] },
  limits: { memoryBytes: null, nanoCpus: null }
}
const edit = { changes, acceptNewImage: false }
const copy = { ...edit, name: 'db-2', start: true }
const names = { settings: ['env', 'limits'], variables: ['PASSWORD'], removedVariables: ['OLD'], acceptNewImage: false }

const consoleOutput: unknown[] = []

beforeEach(() => {
  vi.resetAllMocks()
  consoleOutput.length = 0
  vi.spyOn(console, 'error').mockImplementation((...line) => void consoleOutput.push(line))
  vi.mocked(requireAdmin).mockResolvedValue({ id: 'admin', username: 'admin' } as Awaited<
    ReturnType<typeof requireAdmin>
  >)
})

it('audits the names of what an edit changes, and no values', async () => {
  startContainerEdit.mockResolvedValue({ id: 'job' })
  await expect(editPlatformContainerAction(container, edit)).resolves.toMatchObject({ ok: true, data: { id: 'job' } })
  expect(startContainerEdit).toHaveBeenCalledWith('local', { containerId: 'db', ...edit })
  expect(recordAuditEvent).toHaveBeenCalledWith(
    expect.objectContaining({
      action: 'docker.container.edit',
      resourceType: 'docker_container',
      resourceId: 'db',
      details: { ...names, hostId: 'local' }
    })
  )
  expect(JSON.stringify(vi.mocked(recordAuditEvent).mock.calls)).not.toContain('hunter2')
})

it('audits a copy with its name, and says what it left out', async () => {
  const copied = { id: 'new', leftOut: [{ kind: 'hostname' as const, value: 'shop', network: null }] }
  copyContainer.mockResolvedValue(copied)
  await expect(copyPlatformContainerAction(container, copy)).resolves.toMatchObject({ ok: true, data: copied })
  expect(copyContainer).toHaveBeenCalledWith('local', 'db', copy)
  expect(recordAuditEvent).toHaveBeenCalledWith(
    expect.objectContaining({
      action: 'docker.container.copy',
      resourceId: 'db',
      details: { ...names, name: 'db-2', start: true, hostId: 'local' }
    })
  )
  expect(JSON.stringify(vi.mocked(recordAuditEvent).mock.calls)).not.toContain('hunter2')
})

it('says why an edit was refused, and audits nothing', async () => {
  const message = 'This container is paused. Resume it first.'
  startContainerEdit.mockRejectedValue(
    new OrchestratorRequestError(message, 409, 'request-1', { code: 'docker_change_failed' })
  )
  await expect(editPlatformContainerAction(container, edit)).resolves.toMatchObject({ ok: false, error: { message } })
  expect(recordAuditEvent).not.toHaveBeenCalled()
  expect(consoleOutput.join()).not.toContain('hunter2')
})

it('sends nothing that is not a setting, and repeats no value of it', async () => {
  const wrong = { ...edit, changes: { env: { set: { PASSWORD: 'hunter2\0' }, remove: [] } } }
  for (const result of [
    await editPlatformContainerAction(container, wrong),
    await copyPlatformContainerAction(container, { ...copy, ...wrong }),
    await copyPlatformContainerAction(container, { ...copy, name: '../db' }),
    await editPlatformContainerAction(container, { ...edit, changes: { privileged: true } as never })
  ]) {
    expect(result).toMatchObject({ ok: false, error: { code: 'validation' } })
    expect(JSON.stringify(result)).not.toContain('hunter2')
  }
  expect(startContainerEdit).not.toHaveBeenCalled()
  expect(copyContainer).not.toHaveBeenCalled()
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

it('audits who turned automatic updates on, and says why it was refused', async () => {
  const settings = { enabled: true, delayDays: 3 }
  const update = { ...settings, checkedAt: null, result: null, message: null }
  setContainerAutomaticUpdate.mockResolvedValueOnce(update)
  await expect(setContainerAutomaticUpdateAction(container, settings)).resolves.toMatchObject({
    ok: true,
    data: update
  })
  expect(setContainerAutomaticUpdate).toHaveBeenCalledWith('local', 'db', settings)
  expect(recordAuditEvent).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      action: 'docker.container.automatic_updates',
      resourceId: 'db',
      details: { ...settings, hostId: 'local' }
    })
  )
  const message = 'Docker Swarm runs this container. Update its service instead.'
  setContainerAutomaticUpdate.mockRejectedValueOnce(
    new OrchestratorRequestError(message, 409, 'request-1', { code: 'docker_change_failed' })
  )
  await expect(setContainerAutomaticUpdateAction(container, settings)).resolves.toMatchObject({
    ok: false,
    error: { message }
  })
  await expect(setContainerAutomaticUpdateAction(container, { enabled: true, delayDays: 31 })).resolves.toMatchObject({
    ok: false,
    error: { code: 'validation' }
  })
  expect(setContainerAutomaticUpdate).toHaveBeenCalledTimes(2)
})
