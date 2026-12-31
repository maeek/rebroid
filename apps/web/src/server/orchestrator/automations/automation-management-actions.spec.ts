import { describe, expect, it, vi } from 'vitest'
import { POST as validateWorkflow } from '@/app/api/bff/automations/validate-yaml/route'
import { recordAutomationAudit } from './action-helpers'
import { deleteAutomationsAction, saveAutomationAction } from './automation-management-actions'
import { orchestratorAutomationsClient } from './client'
import type { Automation } from '@/shared/contracts/automation'
vi.mock('next/headers', () => ({ headers: () => Promise.resolve(new Headers()) }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('./action-helpers', async importOriginal => ({
  ...(await importOriginal<typeof import('./action-helpers')>()),
  requireAutomationUser: () => Promise.resolve({ ownerUserId: 'actor', permissions: {} }),
  recordAutomationAudit: vi.fn()
}))
vi.mock('./client', () => ({
  orchestratorAutomationsClient: { update: vi.fn(), remove: vi.fn(), listCommands: vi.fn(), validateYaml: vi.fn() }
}))
describe('workflow update input', () => {
  it('checks command permissions for both YAML preview and persistence', async () => {
    vi.mocked(orchestratorAutomationsClient.validateYaml).mockResolvedValue({
      valid: true,
      definition: {
        spec: {
          inputs: [{ key: 'machine', type: 'android', required: true }],
          steps: [{ uses: 'flow.wait', with: {} }]
        }
      }
    } as never)
    vi.mocked(orchestratorAutomationsClient.listCommands).mockResolvedValue([
      { uses: 'flow.wait', requiredPermissions: ['automations:run'], needs: ['android'] }
    ] as never)
    const input = { yaml: 'example' }
    const preview = await validateWorkflow(
      new Request('https://example.test', {
        method: 'POST',
        body: JSON.stringify(input)
      })
    )
    expect(preview.status).toBe(403)
    await expect(saveAutomationAction({ id: 'workflow', ...input })).resolves.toMatchObject({
      ok: false,
      error: { code: 'forbidden' }
    })
    expect(orchestratorAutomationsClient.update).not.toHaveBeenCalled()
  })
  it('rejects alternate definitions before forwarding to the backend', async () => {
    await expect(
      saveAutomationAction({
        id: 'workflow',
        definition: {
          spec: { inputs: [{ key: 'machine', type: 'android', required: true }], steps: [{ uses: 'android.adbShell' }] }
        }
      } as never)
    ).resolves.toMatchObject({ ok: false })
    expect(orchestratorAutomationsClient.update).not.toHaveBeenCalled()
  })
})

it('deletes several workflows in one request, each with its own check, audit record and result', async () => {
  vi.mocked(orchestratorAutomationsClient.remove).mockImplementation((_, id) =>
    id === 'busy' ? Promise.reject(new Error('refused')) : Promise.resolve({ id, name: id } as Automation)
  )
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  await expect(deleteAutomationsAction(['first', 'busy', '', 'last'])).resolves.toMatchObject({
    ok: true,
    data: [
      { ok: true, data: { id: 'first' } },
      { ok: false, error: { message: 'Could not delete the workflow.' } },
      { ok: false, error: { code: 'validation' } },
      { ok: true, data: { id: 'last' } }
    ]
  })
  expect(vi.mocked(recordAutomationAudit).mock.calls.map(call => call.slice(1, 3))).toEqual([
    ['automation.delete', 'first'],
    ['automation.delete', 'last']
  ])
})
