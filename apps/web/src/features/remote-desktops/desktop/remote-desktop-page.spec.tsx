import type { ComponentProps } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { getBff } from '@/lib/http/bff'
import { remoteDesktopAbilities } from '@/shared/permissions/remote-desktops'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { stubScrolling, stubViewport } from '@/shared/testing/viewport'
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
type Shown = Partial<Pick<ComponentProps<typeof RemoteDesktopPage>, 'abilities' | 'owner' | 'view'>>
const page = (changes: Partial<RemoteDesktop> = {}, { abilities = administrator, owner, view }: Shown = {}) => (
  <TooltipProvider>
    <RemoteDesktopPage
      initial={{ ...previewRemoteDesktop, ...changes }}
      abilities={abilities}
      owner={owner}
      view={view}
    />
  </TooltipProvider>
)
const show = (changes?: Partial<RemoteDesktop>, options?: Shown) =>
  render(page(changes, options), { wrapper: QueryClientWrapper })

beforeEach(() => {
  vi.clearAllMocks()
  mocks.screens.length = 0
  mocks.mounted = 0
  stubViewport('desktop')
  stubScrolling()
  vi.mocked(getBff).mockReturnValue(new Promise(() => {}))
})

it('says why nothing opens while the agent that connects is away, and offers no screen', () => {
  show({ connectsFrom: { hostId: 'lab', name: 'Lab', state: 'away' } })
  expect(screen.queryByTestId('screen')).toBeNull()
  expect(screen.getByText('Lab is not connected to Rebroid.')).toBeInTheDocument()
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
