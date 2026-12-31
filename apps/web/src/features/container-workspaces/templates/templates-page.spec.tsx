import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { getBff } from '@/lib/http/bff'
import {
  deleteWorkspaceTemplateAction,
  deleteWorkspaceTemplatesAction,
  offerWorkspaceTemplateAction
} from '@/server/orchestrator/container-workspaces/template-actions'
import { actionOk } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { managedTemplate, previewGroups, previewTemplates } from './preview-data'
import { TemplatesPage } from './templates-page'
import type { WorkspaceTemplate } from '@/shared/contracts/container-workspaces'

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }))
vi.mock('next/navigation', async original => ({
  ...(await original<typeof import('next/navigation')>()),
  usePathname: () => '/admin/workspaces/templates',
  useRouter: () => router
}))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/server/orchestrator/container-workspaces/template-actions', () => ({
  deleteWorkspaceTemplateAction: vi.fn(),
  deleteWorkspaceTemplatesAction: vi.fn(),
  offerWorkspaceTemplateAction: vi.fn(),
  offerWorkspaceTemplatesAction: vi.fn()
}))

const show = (templates: WorkspaceTemplate[] = previewTemplates) => {
  vi.mocked(getBff).mockResolvedValue({ templates })
  return render(
    <TooltipProvider>
      <TemplatesPage
        source={{ value: { ok: true, data: { templates } } }}
        groups={previewGroups}
      />
    </TooltipProvider>,
    { wrapper: QueryClientWrapper }
  )
}
const row = (name: string) =>
  screen.getAllByRole('row').find(candidate => within(candidate).queryByRole('link', { name }))!

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(offerWorkspaceTemplateAction).mockResolvedValue(actionOk(managedTemplate))
  vi.mocked(deleteWorkspaceTemplateAction).mockResolvedValue(actionOk(undefined))
})

describe('with several selected', () => {
  const [chromium, privateBrowser, unreadable] = previewTemplates
  const select = (...names: string[]) => {
    for (const name of names) fireEvent.click(within(row(name)).getByRole('checkbox'))
  }

  it('deletes them after one question, from the menu of any of them', async () => {
    vi.mocked(deleteWorkspaceTemplatesAction).mockResolvedValue(actionOk([actionOk(undefined), actionOk(undefined)]))
    show()
    select(chromium.name, privateBrowser.name)
    fireEvent.contextMenu(row(privateBrowser.name))
    const remove = await screen.findByRole('menuitem', { name: 'Delete selected (2)' })
    expect(remove).toHaveAttribute('data-variant', 'danger')
    fireEvent.click(remove)
    const dialog = await screen.findByRole('dialog', { name: 'Delete 2 selected workspaces?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() =>
      expect(deleteWorkspaceTemplatesAction).toHaveBeenCalledExactlyOnceWith([chromium.id, privateBrowser.id])
    )
    expect(deleteWorkspaceTemplateAction).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
})
