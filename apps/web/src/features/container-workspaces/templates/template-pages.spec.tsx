import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Toaster } from '@/components/ui/toaster'
import { TooltipProvider } from '@/components/ui/tooltip'
import { saveWorkspaceTemplateAction } from '@/server/orchestrator/container-workspaces/template-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { managedTemplate, previewOptionReads, previewOptions, previewTemplates } from './preview-data'
import { NewTemplateLoading, NewTemplatePage, TemplateLoading, TemplatePage } from './template-pages'
import type { TemplateOptionReads } from './editor-form'
import type { WorkspaceTemplate } from '@/shared/contracts/container-workspaces'

const navigation = vi.hoisted(() => ({ query: '', push: vi.fn(), refresh: vi.fn() }))
vi.mock('next/navigation', async original => ({
  ...(await original<typeof import('next/navigation')>()),
  usePathname: () => '/admin/workspaces/templates/new',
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
      <NewTemplatePage {...previewOptionReads} />
    </TooltipProvider>,
    { wrapper: QueryClientWrapper }
  )
}
const showSaved = (template: WorkspaceTemplate = managedTemplate) =>
  render(
    <TooltipProvider>
      <TemplatePage
        {...previewOptionReads}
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
    expect(navigation.push).toHaveBeenCalledWith('/admin/workspaces/templates/new?image=browser')
    fireEvent.click(screen.getByRole('button', { name: 'Your own image' }))
    expect(navigation.push).toHaveBeenLastCalledWith('/admin/workspaces/templates/new?image=own')
  })

  it('shows the catalogue for an image that is not in it', () => {
    showNew('image=gone')
    expect(screen.getByRole('button', { name: 'Chromium' })).toBeInTheDocument()
  })

  it('is created as the image suggests, then returns to the list', async () => {
    showNew('image=browser')
    expect(screen.getByRole('textbox', { name: 'Name*' })).toHaveValue('Chromium')
    create()
    await waitFor(() => expect(navigation.push).toHaveBeenCalledWith('/admin/workspaces/templates'))
    expect(saveWorkspaceTemplateAction).toHaveBeenCalledWith(
      expect.objectContaining({ id: null, name: 'Chromium', image: { source: 'catalogue', id: 'browser' } })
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
    expect(screen.getByText('Rebroid or the image already sets this variable.')).toBeInTheDocument()
  })

  it('does not lose a local address that was typed and not added', async () => {
    showNew('image=browser')
    const entry = screen.getByRole('textbox', { name: 'Add IPv4 destination' })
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
    expect(vi.mocked(saveWorkspaceTemplateAction).mock.calls[0][0].settings.network.localNetworks).toEqual([
      '192.168.1.0/24'
    ])
  })

  it('sets where containers connect with the editors that devices use', async () => {
    showNew('image=browser')
    const access = screen.getByRole('radiogroup', { name: 'Outbound access' })
    fireEvent.click(within(access).getByRole('radio', { name: 'Unrestricted' }))
    expect(screen.queryByRole('textbox', { name: 'Add IPv4 destination' })).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: 'Through an egress gateway' }))
    expect(screen.getByText('Sweden VPN')).toBeInTheDocument()
    create()
    await waitFor(() => expect(saveWorkspaceTemplateAction).toHaveBeenCalledOnce())
    expect(vi.mocked(saveWorkspaceTemplateAction).mock.calls[0][0].settings.network).toEqual({
      internet: true,
      localNetworks: [],
      allLocalNetworks: true,
      egressGatewayId: 'gateway-sweden'
    })
  })

  it('has no internet route without internet', () => {
    showNew('image=browser')
    fireEvent.click(screen.getByRole('radio', { name: 'Approved destinations only' }))
    expect(screen.queryByRole('radiogroup', { name: 'Internet route' })).toBeNull()
  })

  it('loads as the step that the address names', () => {
    navigation.query = 'image=browser'
    render(<NewTemplateLoading />, { wrapper: QueryClientWrapper })
    expect(screen.getByText(/^Everyone who starts this workspace gets a container/)).toBeInTheDocument()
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
    expect(screen.getByText('Containers use the new settings the next time they start.')).toBeInTheDocument()
    type('Name', 'Research')
    await save()
    await waitFor(() =>
      expect(saveWorkspaceTemplateAction).toHaveBeenCalledWith(
        expect.objectContaining({
          id: managedTemplate.id,
          name: 'Research',
          settings: managedTemplate.management!.settings
        })
      )
    )
  })

  it('marks the local addresses that the server refused', async () => {
    const message = 'The range overlaps the network of Rebroid.'
    vi.mocked(saveWorkspaceTemplateAction).mockResolvedValue(
      actionError({ code: 'validation', message, fieldErrors: { 'settings.network.localNetworks': [message] } })
    )
    showSaved(previewTemplates[1])
    type('Name', 'Research')
    await save()
    expect(await screen.findByText(message)).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Add IPv4 destination' })).toHaveFocus())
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

  it('says why a template without a wrong field was refused', async () => {
    vi.mocked(saveWorkspaceTemplateAction).mockResolvedValue(actionError({ code: 'conflict', message: 'Refused.' }))
    render(<Toaster />)
    showSaved()
    type('Name', 'Research')
    await save()
    expect(await screen.findByTestId('toast-danger')).toHaveTextContent('Refused.')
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
    expect(saveWorkspaceTemplateAction).toHaveBeenCalledWith(
      expect.objectContaining({ id: template.id, name: 'Chromium' })
    )
  })
})

describe('before the options are read', () => {
  it('searches and offers an own image at once, then shows the catalogue', async () => {
    navigation.query = ''
    const options = Promise.withResolvers<Extract<TemplateOptionReads['options'], { value: unknown }>['value']>()
    render(
      <TooltipProvider>
        <NewTemplatePage
          options={{ pending: options.promise }}
          gateways={{ value: [] }}
        />
      </TooltipProvider>,
      { wrapper: QueryClientWrapper }
    )
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'chrom' } })
    fireEvent.click(screen.getByRole('button', { name: 'Your own image' }))
    expect(navigation.push).toHaveBeenLastCalledWith('/admin/workspaces/templates/new?image=own')
    expect(screen.queryByRole('status')).toBeNull()

    await act(async () => options.resolve({ ok: true, data: previewOptions }))
    expect(screen.getByRole('searchbox')).toHaveValue('chrom')
    expect(screen.getByRole('button', { name: 'Chromium' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Firefox' })).toBeNull()
  })

  it('keeps what was typed when the gateways come', async () => {
    navigation.query = 'image=browser'
    const gateways = Promise.withResolvers<[]>()
    render(
      <TooltipProvider>
        <NewTemplatePage
          options={previewOptionReads.options}
          gateways={{ pending: gateways.promise }}
        />
      </TooltipProvider>,
      { wrapper: QueryClientWrapper }
    )
    type('Name', 'Research')
    await act(async () => gateways.resolve([]))
    expect(screen.getByRole('textbox', { name: 'Name*' })).toHaveValue('Research')
  })

  it('names the sections of a saved workspace', () => {
    render(<TemplateLoading />, { wrapper: QueryClientWrapper })
    expect(screen.getByRole('heading', { name: 'Resources' })).toBeInTheDocument()
  })

  it('says so when they cannot be read', () => {
    navigation.query = ''
    render(
      <NewTemplatePage
        options={{ value: { ok: false, failure: { kind: 'unavailable', requestId: 'r-7' } } }}
        gateways={{ value: [] }}
      />,
      { wrapper: QueryClientWrapper }
    )
    expect(screen.getByRole('link', { name: 'Back to workspaces' })).toHaveAttribute(
      'href',
      '/admin/workspaces/templates'
    )
    expect(screen.queryByRole('searchbox')).toBeNull()
  })
})
