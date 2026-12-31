import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import {
  deleteContainerWorkspaceAction,
  resetContainerWorkspaceHomeAction,
  setContainerWorkspaceIdleLimitAction,
  startContainerWorkspaceAction,
  stopContainerWorkspaceAction
} from '@/server/orchestrator/container-workspaces/actions'
import { actionError, actionOk, ActionResultError } from '@/shared/actions/action-result'
import { containerWorkspaceAbilities } from '@/shared/permissions/container-workspaces'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { stubScrolling, stubViewport } from '@/shared/testing/viewport'
import { renderWithLocale } from '@/test/i18n'
import { previewCatalog, previewTemplate, previewWorkspace } from '../preview-data'
import { WorkspaceFrame } from './workspace-frame'
import { WorkspacePage } from './workspace-page'
import { WorkspaceRouteSection } from './workspace-section'
import type {
  ContainerWorkspace,
  ContainerWorkspaceCatalog,
  WorkspaceTemplate
} from '@/shared/contracts/container-workspaces'
import type { WorkspaceScreenProps } from '@/shared/ui/stream-frame/workspace-screen'

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }))
const address = vi.hoisted(() => ({ path: '/machines/containers/workspace' }))
vi.mock('next/navigation', async original => ({
  ...(await original<typeof import('next/navigation')>()),
  usePathname: () => address.path,
  useRouter: () => router
}))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/hooks/use-toast', async original => ({
  ...(await original<typeof import('@/hooks/use-toast')>()),
  toastFailure: vi.fn(),
  toast: vi.fn()
}))
vi.mock('@/server/orchestrator/container-workspaces/actions', () => ({
  startContainerWorkspaceAction: vi.fn(),
  stopContainerWorkspaceAction: vi.fn(),
  resetContainerWorkspaceHomeAction: vi.fn(),
  setContainerWorkspaceIdleLimitAction: vi.fn(),
  setContainerWorkspaceColorAction: vi.fn(),
  deleteContainerWorkspaceAction: vi.fn()
}))
vi.mock('@/shared/ui/stream-frame/workspace-screen', () => ({
  WorkspaceScreen: ({ name, canControl, onEnded }: WorkspaceScreenProps) => (
    <button
      type='button'
      onClick={() => onEnded?.('machine_stopped')}
    >
      {`screen of ${name}, ${canControl ? 'controlled' : 'watched'}`}
    </button>
  )
}))

const administrator = containerWorkspaceAbilities({}, true)
type Shown = {
  abilities?: typeof administrator
  catalog?: ContainerWorkspaceCatalog | null
  templates?: WorkspaceTemplate[] | null
  owner?: { name: string | null }
}
const page = (
  changes: Partial<ContainerWorkspace>,
  { abilities = administrator, catalog = previewCatalog, templates = [previewTemplate], owner }: Shown = {}
) => (
  <TooltipProvider>
    <WorkspacePage
      initial={{ ...previewWorkspace, ...changes }}
      catalog={catalog}
      templates={templates}
      abilities={abilities}
      owner={owner}
    />
  </TooltipProvider>
)
const show = (changes: Partial<ContainerWorkspace> = {}, options?: Shown) =>
  render(page(changes, options), { wrapper: QueryClientWrapper })
const refusal = (code: 'open_machine_quota_exceeded' | 'workspace_needs_firewall') =>
  actionError({ code: 'conflict', message: 'Refused.', messageKey: `errors.orchestrator.${code}` })
/** What takes the place of the screen. */
const stage = () => screen.getByRole('region', { name: 'Screen of Research browser' })
const openMenu = () => {
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
  return screen.findByRole('menu')
}
const choose = async (name: string) => fireEvent.click(within(await openMenu()).getByRole('menuitem', { name }))
const problem = (code: string, message = 'Said by the orchestrator.') => ({ code, message })

beforeEach(() => {
  vi.clearAllMocks()
  stubViewport('desktop')
  stubScrolling()
  vi.mocked(getBff).mockReturnValue(new Promise(() => {}))
})
afterEach(() => vi.unstubAllGlobals())

describe('the place of the screen', () => {
  it('is the screen while the container runs, with control only where the account has it', () => {
    show()
    expect(screen.getByText('screen of Research browser, controlled')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Screen of Research browser' })).toBeNull()
  })

  it('is a watched screen without control and none at all without access', () => {
    const view = show({}, { abilities: { ...administrator, control: false } })
    expect(screen.getByText('screen of Research browser, watched')).toBeInTheDocument()
    view.unmount()

    show({}, { abilities: { ...administrator, open: false, control: false } })
    expect(screen.queryByText(/^screen of/)).toBeNull()
    expect(screen.getByText('You cannot open this screen')).toBeInTheDocument()
  })

  it.each<[string, Partial<ContainerWorkspace>, string]>([
    ['stopped', { state: 'stopped' }, 'Your files are saved and will be there when you start it again.'],
    ['starting', { state: 'starting' }, 'The screen opens as soon as the container is ready.'],
    ['stopping', { state: 'stopping' }, 'Your files stay in the profile.'],
    ['removing', { state: 'removing' }, 'Removing the container and its network.'],
    ['unknown', { state: 'unknown' }, 'The container engine is not responding'],
    [
      'firewallNeeded',
      { state: 'stopped', problem: problem('workspace_needs_firewall') },
      'This container only runs behind the firewall service, which is not available.'
    ],
    [
      'stoppedByItself',
      { state: 'stopped', problem: problem('workspace_not_running') },
      'The container stopped unexpectedly'
    ],
    [
      'limitReached',
      { state: 'stopped', problem: problem('workspace_limit_reached') },
      'Your running containers already use all the memory or CPUs your account can have. Stop one to start this one.'
    ],
    [
      'failed',
      { state: 'stopped', problem: problem('workspace_host_memory') },
      'The server does not have enough free memory to start this container.'
    ],
    ['failed', { state: 'stopped', problem: problem('not_a_known_code') }, 'Said by the orchestrator.']
  ])('says it is %s', (state, changes, text) => {
    show(changes)
    expect(stage()).toHaveAttribute('data-state', state)
    expect(within(stage()).getByText(text)).toBeInTheDocument()
  })

  it('shows how far the image download is', () => {
    show({ state: 'starting', pull: { phase: 'transferring-layers', layersDone: 3, layersTotal: 12 } })
    expect(stage()).toHaveAttribute('data-state', 'downloading')
    expect(screen.getByText('3 of 12 layers')).toBeInTheDocument()
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25')
    expect(screen.getAllByText('Downloading image').length).toBeGreaterThan(0)
  })

  it('names a missing firewall before a start is tried', () => {
    show({ state: 'stopped' }, { templates: [{ ...previewTemplate, needsFirewall: true }] })
    expect(stage()).toHaveAttribute('data-state', 'firewallNeeded')
  })

  it('says why a container cannot start again, without a way to start it', () => {
    const deleted = show({ state: 'stopped', template: null })
    expect(stage()).toHaveAttribute('data-state', 'templateDeleted')
    expect(within(stage()).getByText('The workspace it was created from has been deleted.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Start' })).toBeNull()
    deleted.unmount()

    show({ state: 'stopped' }, { templates: [] })
    expect(stage()).toHaveAttribute('data-state', 'withdrawn')
    expect(screen.queryByRole('button', { name: 'Start' })).toBeNull()
  })

  it('tells an administrator that the settings of its workspace cannot be read', () => {
    const management = {
      audience: 'everyone',
      groupIds: [],
      imageReference: null,
      settings: null,
      containers: 1
    } as const
    show({ state: 'stopped' }, { templates: [{ ...previewTemplate, management: { ...management, groupIds: [] } }] })
    expect(stage()).toHaveAttribute('data-state', 'templateUnreadable')
    expect(screen.queryByRole('button', { name: 'Start' })).toBeNull()
  })

  it('leaves the start to the orchestrator while the templates could not be read', () => {
    show({ state: 'stopped' }, { templates: null })
    expect(stage()).toHaveAttribute('data-state', 'stopped')
    for (const start of screen.getAllByRole('button', { name: 'Start' })) expect(start).toBeEnabled()
  })

  it('names the versions of an unsupported image to administrators', () => {
    const failed = { state: 'stopped', problem: problem('workspace_image_unsupported', 'Selkies 1 and 2.') } as const
    const user = show(failed)
    expect(within(stage()).getByText('Rebroid cannot show the screen of this image.')).toBeInTheDocument()
    user.unmount()
    show(failed, { owner: { name: 'Alex Kim' } })
    expect(within(stage()).getByText('Selkies 1 and 2.')).toBeInTheDocument()
  })

  it('speaks Polish', () => {
    renderWithLocale(page({ state: 'stopped' }), 'pl', { wrapper: QueryClientWrapper })
    const place = screen.getByRole('region', { name: 'Ekran kontenera Research browser' })
    expect(within(place).getByRole('button', { name: 'Uruchom' })).toBeInTheDocument()
  })
})

describe('switching it', () => {
  it('has one button that fits its state, and everything else in a menu that ends with Delete', async () => {
    const running = show()
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument()
    const items = within(await openMenu()).getAllByRole('menuitem')
    expect(items.map(({ textContent }) => textContent)).toEqual(['Change when it stops', 'Change icon color', 'Delete'])
    running.unmount()

    show({ state: 'stopped' })
    const stopped = within(await openMenu()).getAllByRole('menuitem')
    expect(stopped.map(({ textContent }) => textContent)).toEqual([
      'Start without saved files',
      'Change when it stops',
      'Change icon color',
      'Reset profile',
      'Delete'
    ])
  })

  it('starts from the place of the screen and shows the state of the answer', async () => {
    vi.mocked(startContainerWorkspaceAction).mockResolvedValue(actionOk({ ...previewWorkspace, state: 'starting' }))
    show({ state: 'stopped' })
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull()
    fireEvent.click(within(stage()).getByRole('button', { name: 'Start' }))
    await waitFor(() => expect(stage()).toHaveAttribute('data-state', 'starting'))
    expect(startContainerWorkspaceAction).toHaveBeenCalledWith({ id: previewWorkspace.id })
  })

  it('says in the same place why a start was refused', async () => {
    vi.mocked(startContainerWorkspaceAction).mockResolvedValue(refusal('open_machine_quota_exceeded'))
    show({ state: 'stopped' })
    fireEvent.click(within(stage()).getByRole('button', { name: 'Start' }))
    await waitFor(() => expect(stage()).toHaveAttribute('data-state', 'limitReached'))
    expect(within(stage()).getByText(/Open machine limit reached\./)).toBeInTheDocument()
    for (const start of screen.getAllByRole('button', { name: 'Start' })) expect(start).toBeEnabled()
  })

  it('shows an administrator what of the workspace does not fit', async () => {
    vi.mocked(startContainerWorkspaceAction).mockResolvedValue(
      actionError({ code: 'conflict', message: 'At most 8192 MB of memory.' })
    )
    show({ state: 'stopped' }, { owner: { name: 'Alex Kim' } })
    fireEvent.click(within(stage()).getByRole('button', { name: 'Start' }))
    await waitFor(() => expect(stage()).toHaveAttribute('data-state', 'failed'))
    expect(within(stage()).getByText(/At most 8192 MB of memory\./)).toBeInTheDocument()
  })

  it('stops a running container', async () => {
    vi.mocked(stopContainerWorkspaceAction).mockResolvedValue(actionOk({ ...previewWorkspace, state: 'stopping' }))
    show()
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
    await waitFor(() => expect(stage()).toHaveAttribute('data-state', 'stopping'))
  })

  it('offers no change to an account that may only look', () => {
    show({ state: 'stopped' }, { abilities: containerWorkspaceAbilities({ 'container-workspaces:view': true }, false) })
    for (const name of ['Start', 'Stop', 'More actions']) expect(screen.queryByRole('button', { name })).toBeNull()
  })
})

describe('a container with saved files', () => {
  it('starts without them on request, and says what becomes of this run', async () => {
    vi.mocked(startContainerWorkspaceAction).mockResolvedValue(
      actionOk({ ...previewWorkspace, cleanRun: true, state: 'starting' })
    )
    show({ state: 'stopped' })
    fireEvent.click(screen.getByRole('button', { name: 'Start without saved files' }))
    await waitFor(() => expect(stage()).toHaveAttribute('data-state', 'starting'))
    expect(startContainerWorkspaceAction).toHaveBeenCalledExactlyOnceWith({
      id: previewWorkspace.id,
      start: { clean: true }
    })
    expect(screen.getByText('Ephemeral')).toBeInTheDocument()
    expect(screen.getByText(/^This run started without the saved files\./)).toBeInTheDocument()
  })

  it('asks before it stops a run without them', async () => {
    show({ cleanRun: true })
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
    expect(await screen.findByRole('dialog', { name: 'Stop Research browser?' })).toBeInTheDocument()
  })

  it('deletes them only while it is stopped, and after a yes', async () => {
    vi.mocked(resetContainerWorkspaceHomeAction).mockResolvedValue(actionOk({ ...previewWorkspace, state: 'stopped' }))
    const running = show()
    expect(within(await openMenu()).queryByRole('menuitem', { name: 'Reset profile' })).toBeNull()
    running.unmount()

    show({ state: 'stopped' })
    await choose('Reset profile')
    const dialog = await screen.findByRole('dialog', { name: 'Reset the profile of Research browser?' })
    expect(resetContainerWorkspaceHomeAction).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reset profile' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(resetContainerWorkspaceHomeAction).toHaveBeenCalledExactlyOnceWith(previewWorkspace.id)
  })
})

describe('when it stops because nobody watches', () => {
  const change = () => screen.queryByRole('button', { name: 'Change when this container stops' })

  it('is shown to everyone and changed only with the permission', () => {
    show({}, { abilities: { ...administrator, changeIdleLimit: false } })
    expect(screen.getByText('After 60 minutes')).toBeInTheDocument()
    expect(change()).toBeNull()
  })

  it('can be never', async () => {
    vi.mocked(setContainerWorkspaceIdleLimitAction).mockResolvedValue(
      actionOk({ ...previewWorkspace, idleLimit: { minutes: null, inheritedMinutes: 60, own: true } })
    )
    show()
    fireEvent.click(change()!)
    const dialog = await screen.findByRole('dialog', { name: 'Stop when not in use' })
    expect(within(dialog).getByText('The workspace stops it after 60 minutes.')).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Never' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByText('Never')).toBeInTheDocument()
    expect(setContainerWorkspaceIdleLimitAction).toHaveBeenCalledExactlyOnceWith({
      id: previewWorkspace.id,
      limit: { minutes: 0 }
    })
  })
})

describe('a container that keeps no files', () => {
  const askToStop = async () => {
    show({ keepsHome: false })
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
    return screen.findByRole('dialog', { name: 'Stop Research browser?' })
  }

  it('says so, and what a stop did to them', () => {
    const running = show({ keepsHome: false, stopsAt: '2026-12-24T10:35:00.000Z' })
    expect(screen.getByText('Ephemeral')).toBeInTheDocument()
    expect(screen.getByText(/keep it running\. Its files are deleted when it stops\.$/)).toBeInTheDocument()
    expect(screen.getByText('Ephemeral. Files and settings are deleted when the container stops.')).toBeInTheDocument()
    running.unmount()
    show({ keepsHome: false, state: 'stopped' })
    expect(within(stage()).getByText(/^This container does not keep files\./)).toBeInTheDocument()
  })

  it('stops only after a yes that names the loss', async () => {
    vi.mocked(stopContainerWorkspaceAction).mockResolvedValue(
      actionOk({ ...previewWorkspace, keepsHome: false, state: 'stopping' })
    )
    const dialog = await askToStop()
    expect(
      within(dialog).getByText('All files in this container are deleted when it stops. They cannot be recovered.')
    ).toBeInTheDocument()
    expect(stopContainerWorkspaceAction).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stop and delete files' }))
    await waitFor(() => expect(stage()).toHaveAttribute('data-state', 'stopping'))
    expect(stopContainerWorkspaceAction).toHaveBeenCalledExactlyOnceWith(previewWorkspace.id)
  })

  it('keeps running when the answer is no', async () => {
    const dialog = await askToStop()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(stopContainerWorkspaceAction).not.toHaveBeenCalled()
  })

  it('is deleted without a question about its profile', async () => {
    vi.mocked(deleteContainerWorkspaceAction).mockResolvedValue(actionOk({ ...previewWorkspace, state: 'removing' }))
    show({ keepsHome: false })
    await choose('Delete')
    const dialog = await screen.findByRole('dialog', { name: 'Delete Research browser?' })
    expect(within(dialog).queryByRole('checkbox')).toBeNull()
    expect(within(dialog).getByText(/together with its files\.$/)).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() =>
      expect(deleteContainerWorkspaceAction).toHaveBeenCalledWith({
        id: previewWorkspace.id,
        removal: { deleteHome: true }
      })
    )
  })
})

describe('news about it', () => {
  it('says when it stops because nobody watches', () => {
    show({ stopsAt: '2026-12-24T10:35:00.000Z' })
    expect(screen.getByText(/^Stops at /)).toBeInTheDocument()
    // The heading and the bar of a phone each have it; CSS shows one of them.
    expect(screen.getAllByText('Stopping soon')).toHaveLength(2)
  })

  it('keeps the screen and names a change that failed while it runs', () => {
    show({ problem: problem('not_a_known_code', 'The container did not stop.') })
    expect(screen.getByText(/^screen of/)).toBeInTheDocument()
    expect(screen.getByText('The last action did not finish')).toBeInTheDocument()
    expect(screen.getByText('The container did not stop.')).toBeInTheDocument()
  })

  it('reads the container again when its screen ends', async () => {
    vi.mocked(getBff).mockResolvedValue(previewWorkspace)
    show()
    await waitFor(() => expect(getBff).toHaveBeenCalledTimes(1))
    vi.mocked(getBff).mockResolvedValue({ ...previewWorkspace, state: 'stopped' })
    fireEvent.click(screen.getByText(/^screen of/))
    await waitFor(() => expect(stage()).toHaveAttribute('data-state', 'stopped'))
  })

  it('keeps an open screen while the container engine is silent', async () => {
    vi.mocked(getBff).mockResolvedValue({ ...previewWorkspace, state: 'unknown' })
    show()
    expect(await screen.findByText('The container engine is not responding')).toBeInTheDocument()
    expect(screen.getByText(/^screen of/)).toBeInTheDocument()
  })

  it('leaves for the machines when it is gone', async () => {
    vi.mocked(getBff).mockRejectedValue(
      new ActionResultError({ code: 'not_found', message: 'Gone.', requestId: 'request' })
    )
    show()
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/machines'))
  })
})

describe('its details', () => {
  it('names the workspace and the image with its date, the limits, the idle stop and what is kept', () => {
    show(
      { template: { id: previewTemplate.id, name: 'Safe browser' } },
      { templates: [{ ...previewTemplate, name: 'Safe browser' }], owner: { name: 'Alex Kim' } }
    )
    for (const text of ['Safe browser', 'Dec 22, 2026', '1 CPU', 'After 60 minutes', 'Alex Kim'])
      expect(screen.getByText(text)).toBeInTheDocument()
    // Under the name and in the details.
    expect(screen.getAllByText('Chromium')).toHaveLength(2)
    expect(screen.getByText(/Rebroid backups do not include profiles\./)).toBeInTheDocument()
    expect(screen.queryByText('Image update')).toBeNull()
  })

  it('gives no date for a digest that is no longer offered', () => {
    show({ image: { ...previewWorkspace.image, digest: 'sha256:old', updateAvailable: true } })
    expect(screen.queryByText('Image date')).toBeNull()
    expect(screen.getByText('Image update')).toBeInTheDocument()
  })

  it('leaves out the digest of an image that has none', () => {
    show({ image: { ...previewWorkspace.image, id: '', name: 'ghcr.io/example/desktop:1', digest: '' } })
    // Under the name and in the details, without a digest beside it.
    expect(screen.getAllByText('ghcr.io/example/desktop:1')).toHaveLength(2)
    expect(screen.queryByText('Image digest')).toBeNull()
    expect(screen.queryByText('Image date')).toBeNull()
  })

  it('keeps what the container itself says when the images could not be read', () => {
    show({}, { catalog: null, templates: null })
    expect(screen.getByText('After 60 minutes')).toBeInTheDocument()
    expect(screen.getByText('Memory limit')).toBeInTheDocument()
  })
})

describe('deleting it', () => {
  const ask = async () => {
    show({ state: 'stopped' })
    await choose('Delete')
    return screen.findByRole('dialog', { name: 'Delete Research browser?' })
  }

  it('keeps the profile unless it is ticked', async () => {
    vi.mocked(deleteContainerWorkspaceAction).mockResolvedValue(actionOk({ ...previewWorkspace, state: 'removing' }))
    const dialog = await ask()
    expect(within(dialog).getByRole('checkbox', { name: 'Also delete the profile' })).not.toBeChecked()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/machines'))
    expect(deleteContainerWorkspaceAction).toHaveBeenCalledWith({
      id: previewWorkspace.id,
      removal: { deleteHome: false }
    })
    expect(toast).toHaveBeenCalledWith({ title: 'Deleting Research browser', variant: 'info' })
  })

  it('deletes the profile when it is ticked, and stays open when it is refused', async () => {
    vi.mocked(deleteContainerWorkspaceAction).mockResolvedValue(refusal('workspace_needs_firewall'))
    const dialog = await ask()
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Also delete the profile' }))
    expect(within(dialog).getByText(/^The files cannot be recovered\./)).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(await within(dialog).findByText(/only runs behind the firewall service/)).toBeInTheDocument()
    expect(deleteContainerWorkspaceAction).toHaveBeenCalledWith({
      id: previewWorkspace.id,
      removal: { deleteHome: true }
    })
    expect(router.replace).not.toHaveBeenCalled()
  })
})

describe('on a phone', () => {
  beforeEach(() => stubViewport('phone'))

  it('shows the page first, and opens the screen only once it is asked for', () => {
    show()
    expect(screen.queryByText(/^screen of/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Screen' }))
    expect(screen.getByText('screen of Research browser, controlled')).toBeInTheDocument()
  })
})

describe('its files', () => {
  it('have a page of their own for an account that controls the screen', () => {
    const view = show()
    expect(screen.getByRole('link', { name: 'Files' })).toHaveAttribute(
      'href',
      `/machines/containers/${previewWorkspace.id}/files`
    )
    view.unmount()
    show({}, { abilities: { ...administrator, control: false } })
    expect(screen.queryByRole('link', { name: 'Files' })).toBeNull()
  })
})

describe('the section that the address names', () => {
  afterEach(() => {
    address.path = '/machines/containers/workspace'
  })
  const catalog = { pending: new Promise<ContainerWorkspaceCatalog>(() => {}) }
  const frame = (abilities = administrator) => (
    <TooltipProvider>
      <WorkspaceFrame
        initial={previewWorkspace}
        catalog={catalog}
        templates={{ pending: new Promise<WorkspaceTemplate[]>(() => {}) }}
        abilities={abilities}
      >
        <WorkspaceRouteSection>{null}</WorkspaceRouteSection>
      </WorkspaceFrame>
    </TooltipProvider>
  )

  it('shows with the frame, without the page or the images of the orchestrator', () => {
    const { rerender } = render(frame(), { wrapper: QueryClientWrapper })
    expect(screen.getByRole('region', { name: 'Details' })).toHaveTextContent(previewWorkspace.image.name)
    address.path = '/machines/containers/workspace/files'
    rerender(frame())
    expect(screen.queryByRole('region', { name: 'Details' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Files' })).toHaveAttribute('aria-current', 'page')
  })

  it('stays empty where the account may not open it', () => {
    address.path = '/machines/containers/workspace/workflows'
    render(frame(), { wrapper: QueryClientWrapper })
    expect(screen.queryByRole('region', { name: 'Details' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Workflows' })).toBeNull()
  })
})
