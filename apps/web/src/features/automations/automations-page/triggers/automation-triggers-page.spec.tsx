import { render as renderBase, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { actionOk } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { AutomationTriggersPreview } from './automation-triggers-preview'

const render = (ui: Parameters<typeof renderBase>[0], options?: Parameters<typeof renderBase>[1]) =>
  renderBase(ui, { wrapper: QueryClientWrapper, ...options })

const push = vi.fn<(href: string) => void>()
const refresh = vi.fn()

vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => '/',
  useRouter: () => ({ push, refresh }),
  useSearchParams: () => new URLSearchParams(window.location.search)
}))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))
vi.mock('@/server/orchestrator/automations/automation-trigger-actions', () => ({
  createAutomationTriggerAction: vi.fn(),
  deleteAutomationTriggerAction: vi.fn(),
  deleteAutomationTriggersAction: vi.fn(),
  updateAutomationTriggerAction: vi.fn(),
  setAutomationTriggersEnabledAction: vi.fn(),
  runAutomationTriggerAction: vi.fn(),
  runAutomationTriggersAction: vi.fn()
}))
beforeEach(() => {
  vi.resetAllMocks()
  window.history.replaceState(null, '', '/')
})

describe('Triggers editor workflow', () => {
  it('preselects the saved workflow when creating its schedule', async () => {
    window.history.replaceState(null, '', '/automations/schedules?create=1&workflow=preview-workflow')
    render(<AutomationTriggersPreview />)
    const dialog = await screen.findByRole('dialog', { name: 'New schedule' })
    expect(within(dialog).getByRole('combobox', { name: /Workflow/ })).toHaveValue('Daily inventory check')
    expect(window.location.search).toBe('')
  })

  it('says which step keeps the workflow off a schedule, and does not let anybody save it', async () => {
    const refusal = 'The administrator does not let scheduled workflows update containers.'
    vi.stubGlobal('fetch', (url: string) =>
      Promise.resolve(
        Response.json(
          actionOk(url.includes('/plan-check') ? { problems: [{ step: 'Update web', message: refusal }] } : {})
        )
      )
    )
    window.history.replaceState(null, '', '/automations/schedules?create=1&workflow=preview-workflow')
    render(<AutomationTriggersPreview />)
    const dialog = await screen.findByRole('dialog', { name: 'New schedule' })
    expect(await within(dialog).findByText(`Update web: ${refusal}`)).toBeVisible()
    expect(within(dialog).getByRole('button', { name: 'Create schedule' })).toBeDisabled()
  })
})
