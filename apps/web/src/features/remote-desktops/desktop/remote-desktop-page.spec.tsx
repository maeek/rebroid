import type { ComponentProps } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { getBff, sendBff } from '@/lib/http/bff'
import { deleteRemoteDesktopAction, updateRemoteDesktopAction } from '@/server/orchestrator/remote-desktops/actions'
import { ActionResultError, actionError, actionOk } from '@/shared/actions/action-result'
import { remoteDesktopAbilities } from '@/shared/permissions/remote-desktops'
import { plainConnectionAccess } from '@/shared/testing/connection-access'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { stubScrolling, stubViewport } from '@/shared/testing/viewport'
import { renderWithLocale } from '@/test/i18n'
import { previewRemoteDesktop } from '../preview-data'
import { RemoteDesktopPage } from './remote-desktop-page'
import type { RemoteDesktop } from '@/shared/contracts/remote-desktops'
import type { RemoteScreen } from '@/shared/ui/remote-screen/remote-screen'

type ScreenProps = ComponentProps<typeof RemoteScreen>
const mocks = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() },
  screens: [] as unknown[],
  mounted: 0
}))
vi.mock('next/navigation', async original => ({
  ...(await original<typeof import('next/navigation')>()),
  usePathname: () => '/machines/remote/desktop',
  useRouter: () => mocks.router
}))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))
vi.mock('@/shared/model/recent-apps/recent-apps', () => ({ rememberRecentApp: vi.fn() }))
vi.mock('@/hooks/use-toast', async original => ({
  ...(await original<typeof import('@/hooks/use-toast')>()),
  toast: vi.fn()
}))
vi.mock('@/server/orchestrator/remote-desktops/actions', () => ({
  updateRemoteDesktopAction: vi.fn(),
  deleteRemoteDesktopAction: vi.fn()
}))
vi.mock('@/shared/ui/remote-screen/remote-screen', async () => {
  const { useState } = await import('react')
  return {
    RemoteScreen: (props: ScreenProps) => {
      const [instance] = useState(() => (mocks.mounted += 1))
      mocks.screens.push(props)
      return <div data-testid='screen'>{`${props.protocol} screen ${instance} of ${props.name}`}</div>
    }
  }
})

const administrator = remoteDesktopAbilities({}, true)
type Shown = Partial<Pick<ComponentProps<typeof RemoteDesktopPage>, 'abilities' | 'available' | 'owner' | 'view'>>
const page = (
  changes: Partial<RemoteDesktop> = {},
  { abilities = administrator, available = true, owner, view }: Shown = {}
) => (
  <TooltipProvider>
    <RemoteDesktopPage
      initial={{ ...previewRemoteDesktop, ...changes }}
      available={available}
      abilities={abilities}
      owner={owner}
      view={view}
    />
  </TooltipProvider>
)
const show = (changes?: Partial<RemoteDesktop>, options?: Shown) =>
  render(page(changes, options), { wrapper: QueryClientWrapper })
const lastScreen = () => mocks.screens.at(-1) as ScreenProps
const openMenu = () => {
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }))
  return screen.findByRole('menu')
}
const choose = async (name: string) => fireEvent.click(within(await openMenu()).getByRole('menuitem', { name }))

beforeEach(() => {
  vi.clearAllMocks()
  mocks.screens.length = 0
  mocks.mounted = 0
  stubViewport('desktop')
  stubScrolling()
  vi.mocked(getBff).mockReturnValue(new Promise(() => {}))
})
afterEach(() => vi.unstubAllGlobals())

describe('the screen', () => {
  it('waits for a click and reaches the server only for this entry', async () => {
    show()
    const props = lastScreen()
    expect(props).toMatchObject({
      protocol: 'rdp',
      connectAtOnce: false,
      viewerHref: `/viewer/remote/${previewRemoteDesktop.id}`,
      dock: { pageHref: `/machines/remote/${previewRemoteDesktop.id}` }
    })
    expect(sendBff).not.toHaveBeenCalled()

    const url = `/api/bff/remote-desktops/${previewRemoteDesktop.id}`
    vi.mocked(sendBff).mockResolvedValue({ url: 'wss://rebroid.example/console/remote/sessions/1' })
    const { signal } = new AbortController()
    await act(async () => void (await props.createSession(signal, { askSignIn: true })))
    expect(sendBff).toHaveBeenLastCalledWith(
      `${url}/sessions`,
      { protocol: 'rdp', host: 'office.example.com', port: 3389, askSignIn: true },
      'POST',
      signal
    )
    await act(async () => void (await props.onTrust('SHA256:other')))
    expect(sendBff).toHaveBeenLastCalledWith(`${url}/identity`, { fingerprint: 'SHA256:other' })
  })

  it('uses a sign-in that was saved while connecting, and leaves everything else as it is now', async () => {
    show()
    const renamed = { ...previewRemoteDesktop, name: 'Renamed' }
    vi.mocked(getBff).mockResolvedValue(renamed)
    vi.mocked(updateRemoteDesktopAction).mockResolvedValue(actionOk({ ...renamed, signInId: 'one' }))
    await act(async () => void (await lastScreen().chooseSignIn?.('one', '')))
    expect(updateRemoteDesktopAction).toHaveBeenCalledExactlyOnceWith({
      id: previewRemoteDesktop.id,
      desktop: expect.objectContaining({
        protocol: 'rdp',
        host: 'office.example.com',
        port: 3389,
        ...plainConnectionAccess,
        name: 'Renamed',
        signInId: 'one'
      })
    })
    await waitFor(() => expect(lastScreen()).toMatchObject({ name: 'Renamed', signInId: 'one' }))
    expect(screen.getByTestId('screen')).toHaveTextContent('screen 1')
  })

  it('uses no saved sign-in at another address, and offers none without the permission to change the entry', async () => {
    const view = show()
    vi.mocked(getBff).mockResolvedValue({ ...previewRemoteDesktop, host: 'other.example.com' })
    await expect(lastScreen().chooseSignIn?.('one', '')).rejects.toThrow('has another address')
    expect(updateRemoteDesktopAction).not.toHaveBeenCalled()
    view.unmount()
    show({}, { abilities: { view: true, create: false, open: true } })
    expect(lastScreen().chooseSignIn).toBeUndefined()
  })

  it('is another screen once the address changed, so nothing typed stays with it', async () => {
    show()
    expect(screen.getByTestId('screen')).toHaveTextContent('screen 1')
    const dock = lastScreen().dock?.id
    vi.mocked(updateRemoteDesktopAction).mockResolvedValue(
      actionOk({ ...previewRemoteDesktop, host: 'other.example.com' })
    )
    await choose('Edit')
    const dialog = await screen.findByRole('dialog', { name: 'Edit Office PC' })
    expect(within(dialog).queryByText(/closes open connections/)).toBeNull()
    fireEvent.change(within(dialog).getByRole('textbox', { name: /^Address/ }), {
      target: { value: 'other.example.com' }
    })
    expect(within(dialog).getByText(/closes open connections/)).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.getByTestId('screen')).toHaveTextContent('screen 2'))
    expect(lastScreen().dock?.id).not.toBe(dock)
    expect(updateRemoteDesktopAction).toHaveBeenCalledWith({
      id: previewRemoteDesktop.id,
      desktop: {
        protocol: 'rdp',
        host: 'other.example.com',
        port: 3389,
        name: 'Office PC',
        color: null,
        ...plainConnectionAccess
      }
    })
  })

  it.each(['the session was withdrawn', 'the server said so'])(
    'is another screen once somebody else changed the address and %s',
    async how => {
      show()
      const props = lastScreen()
      vi.mocked(getBff).mockResolvedValue({ ...previewRemoteDesktop, host: 'other.example.com' })
      if (how === 'the session was withdrawn') act(() => props.onWithdrawn?.())
      else {
        vi.mocked(sendBff).mockRejectedValue(
          new ActionResultError({
            code: 'conflict',
            status: 409,
            message: 'Changed',
            messageKey: 'errors.remoteDesktops.targetChanged',
            requestId: 'req-1'
          })
        )
        await act(async () => {
          await expect(props.createSession(new AbortController().signal, { askSignIn: false })).rejects.toThrow(
            'Changed'
          )
        })
      }
      await waitFor(() => expect(screen.getByTestId('screen')).toHaveTextContent('screen 2'))
    }
  )

  it.each<[string, Partial<RemoteDesktop>, Shown, string]>([
    [
      'without the permission',
      {},
      { abilities: { ...administrator, open: false } },
      'You cannot open this remote desktop'
    ],
    ['without the stream relay', {}, { available: false }, 'This remote desktop cannot be opened'],
    [
      'for a protocol of a later release',
      { protocol: 'other' as RemoteDesktop['protocol'] },
      {},
      'This version of Rebroid does not support its protocol.'
    ]
  ])('gives way to the reason %s, and the rest stays usable', async (_name, changes, options, text) => {
    show(changes, options)
    expect(screen.queryByTestId('screen')).toBeNull()
    expect(within(screen.getByRole('region', { name: 'Screen of Office PC' })).getByText(text)).toBeInTheDocument()
    const menu = await openMenu()
    for (const name of ['Edit', 'Delete']) expect(within(menu).getByRole('menuitem', { name })).toBeInTheDocument()
  })
})

describe('the details', () => {
  const details = () => screen.getByRole('region', { name: 'Details' })

  it('say how it is reached and which certificate is remembered, and whose it is to administrators', () => {
    const view = show({}, { owner: { name: 'Jan' } })
    expect(within(details()).getByText('office.example.com:3389')).toBeInTheDocument()
    expect(within(details()).getByText('Certificate (SHA-256)')).toBeInTheDocument()
    expect(within(details()).getByText(/^3F:1C:9A:/)).toBeInTheDocument()
    expect(within(details()).getByText('Jan')).toBeInTheDocument()
    view.unmount()
    show()
    expect(within(details()).queryByText('Owner')).toBeNull()
  })

  it('name a host key for SSH and nothing for VNC', () => {
    const view = show({ protocol: 'ssh', identity: { pinned: null, offered: null }, lastOpenedAt: null })
    expect(within(details()).getByText('Host key (SHA-256)')).toBeInTheDocument()
    expect(within(details()).getByText('Saved at the first connection')).toBeInTheDocument()
    expect(within(details()).getByText('Not opened yet')).toBeInTheDocument()
    view.unmount()
    show({ protocol: 'vnc', identity: { pinned: null, offered: null } })
    expect(within(details()).queryByText(/SHA-256/)).toBeNull()
  })
})

describe('the actions', () => {
  it('are not offered to an account that may only see and open', () => {
    show({}, { abilities: { view: true, create: false, open: true } })
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull()
  })

  it('delete the entry after a question and leave for the list', async () => {
    vi.mocked(deleteRemoteDesktopAction)
      .mockResolvedValueOnce(actionError({ code: 'upstream_unavailable', message: 'No answer.' }))
      .mockResolvedValue(actionOk(null))
    show()
    await choose('Delete')
    const dialog = await screen.findByRole('dialog', { name: 'Delete Office PC?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(await within(dialog).findByText('The remote desktop was not deleted')).toBeInTheDocument()
    expect(mocks.router.replace).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(mocks.router.replace).toHaveBeenCalledWith('/machines'))
  })
})

it('speaks Polish', () => {
  renderWithLocale(page(), 'pl', { wrapper: QueryClientWrapper })
  expect(screen.getByRole('button', { name: 'Więcej akcji' })).toBeInTheDocument()
  expect(screen.getByRole('region', { name: 'Szczegóły' })).toBeInTheDocument()
})

describe('on a phone', () => {
  beforeEach(() => stubViewport('phone'))

  it('shows the page first, and mounts the screen only once it is asked for', () => {
    show()
    expect(screen.queryByTestId('screen')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Screen' }))
    expect(screen.getByTestId('screen')).toBeInTheDocument()
  })
})

describe('its files', () => {
  it('have a page of their own over SSH and RDP', () => {
    const view = show({ protocol: 'vnc' })
    expect(screen.queryByRole('link', { name: 'Files' })).toBeNull()
    view.unmount()
    for (const protocol of ['ssh', 'rdp'] as const) {
      const { unmount } = show({ protocol })
      expect(screen.getByRole('link', { name: 'Files' })).toHaveAttribute(
        'href',
        `/machines/remote/${previewRemoteDesktop.id}/files`
      )
      unmount()
    }
  })

  it('are a folder that RDP shares with the computer, and connecting for it opens the screen', () => {
    show({ protocol: 'rdp' }, { view: 'files' })
    expect(lastScreen()).toMatchObject({ connectAtOnce: false, sharedFolder: expect.any(String) })
    expect(screen.getByRole('button', { name: 'New folder' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
    expect(lastScreen()).toMatchObject({ connectAtOnce: true, connectRequest: 1 })
  })

  it('are those of the open session over SSH', () => {
    show({ protocol: 'ssh' }, { view: 'files' })
    expect(screen.queryByRole('button', { name: 'New folder' })).toBeNull()
  })
})
