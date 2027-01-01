import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { actionOk } from '@/shared/actions/action-result'
import { previewWorkflowOption } from '@/shared/testing/automation-preview'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { AutomationTriggerFormDialog } from './automation-trigger-form-dialog'
import { editTriggerFormState } from './automation-triggers-page-model'
import { previewTrigger } from './automation-triggers-preview'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh: vi.fn() })
}))
vi.mock('@/server/orchestrator/automations/automation-trigger-actions', () => ({}))

const refusal = 'Not on a schedule.'

const edit = ({ enabled = true, type = 'android' }: { enabled?: boolean; type?: WorkflowMachineType }) => {
  const baseline = editTriggerFormState({ trigger: previewTrigger, machine: undefined })
  const fetched = vi.fn((url: string) =>
    Promise.resolve(
      Response.json(actionOk(url.includes('/plan-check') ? { problems: [{ step: null, message: refusal }] } : {}))
    )
  )
  vi.stubGlobal('fetch', fetched)
  render(
    <AutomationTriggerFormDialog
      open
      form={{ ...baseline, enabled }}
      baseline={baseline}
      automations={[{ ...previewWorkflowOption, machineInputs: [{ key: 'machine', type }] }]}
      machines={[]}
      missing={{}}
      tagSuggestions={[]}
      saving={false}
      onOpenChange={vi.fn()}
      onOpenChangeComplete={vi.fn()}
      onSave={vi.fn()}
      onUpdateForm={vi.fn()}
      onUpdateWorkflow={vi.fn()}
      onUpdateMachine={vi.fn()}
    />,
    { wrapper: QueryClientWrapper }
  )
  return fetched
}
const save = () => screen.getByRole('button', { name: 'Save changes' })

it('does not save a schedule that the limits now refuse', async () => {
  edit({})
  expect(await screen.findByText(refusal)).toBeVisible()
  expect(save()).toBeDisabled()
})

it('lets somebody turn off what the limits refuse', async () => {
  edit({ enabled: false })
  expect(await screen.findByText(refusal)).toBeVisible()
  expect(save()).toBeEnabled()
})

// The server does not look at the steps then, because the schedule cannot run anyway.
it('lets a schedule be renamed whose workflow is now for other machines', () => {
  const fetched = edit({ type: 'virtual-machine' })
  expect(fetched.mock.calls.filter(([url]) => url.includes('/plan-check'))).toEqual([])
  expect(save()).toBeEnabled()
})
