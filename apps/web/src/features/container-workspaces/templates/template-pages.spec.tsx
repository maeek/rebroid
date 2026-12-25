import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { saveWorkspaceTemplateAction } from '@/server/orchestrator/container-workspaces/template-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { managedTemplate, previewOptions, previewTemplates } from './preview-data'
import { NewTemplateLoading, NewTemplatePage, TemplatePage } from './template-pages'
import type { WorkspaceTemplate } from '@/shared/contracts/container-workspaces'

const navigation = vi.hoisted(() => ({ query: '', push: vi.fn(), refresh: vi.fn() }))
vi.mock('next/navigation', async original => ({
  ...(await original<typeof import('next/navigation')>()),
  usePathname: () => '/admin/workspaces/new',
  useRouter: () => navigation,
  useSearchParams: () => new URLSearchParams(navigation.query)
}))
vi.mock('@/server/orchestrator/container-workspaces/template-actions', () => ({
  saveWorkspaceTemplateAction: vi.fn()
}))

const showNew = (query: string) => {
  navigation.query = query
  return render(
    <TooltipProvider>
      <NewTemplatePage {...previewOptions} />
    </TooltipProvider>,
    { wrapper: QueryClientWrapper }
  )
}
const showSaved = (template: WorkspaceTemplate = managedTemplate) =>
  render(
    <TooltipProvider>
      <TemplatePage
        {...previewOptions}
        template={template}
      />
    </TooltipProvider>,
    { wrapper: QueryClientWrapper }
  )
const summary = () => within(screen.getByRole('complementary', { name: 'Summary' }))
const create = () => fireEvent.click(summary().getByRole('button', { name: 'Create workspace' }))
const type = (name: string, value: string) =>
  fireEvent.change(screen.getByRole('textbox', { name: `${name}*` }), { target: { value } })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(saveWorkspaceTemplateAction).mockResolvedValue(actionOk(managedTemplate))
})

describe('a new workspace', () => {
  it('starts at the catalogue and keeps the choice in the address', () => {
    showNew('')
    fireEvent.click(screen.getByRole('button', { name: 'Chromium' }))
    expect(navigation.push).toHaveBeenCalledWith('/admin/workspaces/new?image=browser')
    fireEvent.click(screen.getByRole('button', { name: 'Your own image' }))
    expect(navigation.push).toHaveBeenLastCalledWith('/admin/workspaces/new?image=own')
  })

  it('shows the catalogue for an image that is not in it', () => {
    showNew('image=gone')
    expect(screen.getByRole('button', { name: 'Chromium' })).toBeInTheDocument()
  })

  it('is created as the image suggests, then returns to the list', async () => {
    showNew('image=browser')
    expect(screen.getByRole('textbox', { name: 'Name*' })).toHaveValue('Chromium')
    create()
    await waitFor(() => expect(navigation.push).toHaveBeenCalledWith('/admin/workspaces'))
    expect(saveWorkspaceTemplateAction).toHaveBeenCalledWith(
      null,
      expect.objectContaining({ name: 'Chromium', image: { source: 'catalogue', id: 'browser' } })
    )
  })

  it('marks what is missing only once it is asked for, and moves there', () => {
    showNew('image=own')
    const reference = screen.getByRole('textbox', { name: 'Image reference*' })
    expect(reference).not.toHaveAttribute('aria-invalid', 'true')
    create()
    expect(reference).toHaveAttribute('aria-invalid', 'true')
    expect(reference).toHaveFocus()
    expect(saveWorkspaceTemplateAction).not.toHaveBeenCalled()
  })

  it('refuses a variable of Rebroid where it is typed', () => {
    showNew('image=browser')
    fireEvent.click(screen.getByRole('button', { name: 'Add variable', hidden: true }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Name of variable 1', hidden: true }), {
      target: { value: 'SELKIES_PORT' }
    })
    expect(screen.getByText('Rebroid or the image sets this variable itself.')).toBeInTheDocument()
  })

  it('does not lose a local address that was typed and not added', async () => {
    showNew('image=browser')
    const entry = screen.getByRole('textbox', { name: 'Add local address or range', hidden: true })
    fireEvent.change(entry, { target: { value: '192.168.1.0/24' } })
    expect(entry).not.toHaveAttribute('aria-invalid', 'true')
    create()
    expect(screen.getByText('Add this address or clear the field.')).toBeInTheDocument()
    expect(entry).toHaveFocus()
    expect(saveWorkspaceTemplateAction).not.toHaveBeenCalled()

    fireEvent.keyDown(entry, { key: 'Enter' })
    expect(entry).toHaveValue('')
    create()
    await waitFor(() => expect(saveWorkspaceTemplateAction).toHaveBeenCalledOnce())
    expect(vi.mocked(saveWorkspaceTemplateAction).mock.calls[0][1].settings.network.localNetworks).toEqual([
      '192.168.1.0/24'
    ])
  })

  it('loads as the step that the address names', () => {
    navigation.query = 'image=browser'
    render(<NewTemplateLoading />, { wrapper: QueryClientWrapper })
    expect(screen.getByText(/^Accounts start containers with these settings\./)).toBeInTheDocument()
  })

  it('offers app arguments only where the app takes them', () => {
    showNew('image=desktop')
    expect(screen.queryByText('App arguments')).toBeNull()
  })
})

describe('a saved workspace', () => {
  const save = async () => fireEvent.click(await screen.findByRole('button', { name: /^Save/ }))

  it('says when a change applies and saves it', async () => {
    showSaved()
    expect(screen.getByText('Changes apply to a container when it starts next.')).toBeInTheDocument()
    type('Name', 'Research')
    await save()
    await waitFor(() =>
      expect(saveWorkspaceTemplateAction).toHaveBeenCalledWith(
        managedTemplate.id,
        expect.objectContaining({ name: 'Research', settings: managedTemplate.management!.settings })
      )
    )
  })

  it('opens the section of a field that the server refused', async () => {
    vi.mocked(saveWorkspaceTemplateAction).mockResolvedValue(
      actionError({
        code: 'validation',
        message: 'The range overlaps the network of Rebroid.',
        fieldErrors: { 'settings.network.localNetworks': ['The range overlaps the network of Rebroid.'] }
      })
    )
    showSaved(previewTemplates[1])
    const internet = screen.getByRole('switch', { name: 'Internet', hidden: true })
    expect(internet).not.toBeVisible()
    type('Name', 'Research')
    await save()
    expect(await screen.findByText('The range overlaps the network of Rebroid.')).toBeInTheDocument()
    expect(internet).toBeVisible()
  })

  it('moves to a refusal of the variables, which marks no row', async () => {
    const message = 'CHROME_CLI already has the arguments for the app.'
    vi.mocked(saveWorkspaceTemplateAction).mockResolvedValue(
      actionError({ code: 'validation', message, fieldErrors: { 'settings.environment': [message] } })
    )
    showSaved(previewTemplates[1])
    type('Name', 'Research')
    await save()
    expect(await screen.findByText(message)).toBeInTheDocument()
    await waitFor(() => expect(document.activeElement?.textContent).toBe(message))
  })

  it('shows a refusal without a field above the form', async () => {
    vi.mocked(saveWorkspaceTemplateAction).mockResolvedValue(actionError({ code: 'conflict', message: 'Refused.' }))
    showSaved()
    type('Name', 'Research')
    await save()
    expect(await screen.findByText(/Refused\./)).toBeInTheDocument()
  })

  it('can store the defaults over settings that cannot be read', async () => {
    const template: WorkspaceTemplate = {
      ...managedTemplate,
      management: { ...managedTemplate.management!, settings: null }
    }
    showSaved(template)
    expect(screen.getByText('The saved settings cannot be read')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save these settings' }))
    await waitFor(() => expect(screen.queryByText('The saved settings cannot be read')).toBeNull())
    expect(saveWorkspaceTemplateAction).toHaveBeenCalledWith(template.id, expect.objectContaining({ name: 'Chromium' }))
  })
})
