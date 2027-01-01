import { describe, expect, it, vi } from 'vitest'
import { POST as validateWorkflow } from '@/app/api/bff/automations/validate-yaml/route'
import { saveAutomationAction } from './automation-management-actions'
import { orchestratorAutomationsClient } from './client'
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
      errors: [],
      definition: {
        spec: {
          inputs: [{ key: 'machine', type: 'android', required: true }],
          steps: [{ id: 'wait', uses: 'flow.wait', with: {} }]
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
    await expect(preview.json()).resolves.toMatchObject({
      data: {
        valid: false,
        problems: [{ stepId: 'wait', field: null, message: expect.stringContaining('applications:control-viewer') }]
      }
    })
    await expect(saveAutomationAction({ id: 'workflow', ...input })).resolves.toMatchObject({
      ok: false,
      error: { code: 'forbidden' }
    })
    expect(orchestratorAutomationsClient.update).not.toHaveBeenCalled()
  })
})
