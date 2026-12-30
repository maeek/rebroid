import { useEffect } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import { usePathname, useSearchParams, type ReadonlyURLSearchParams } from 'next/navigation'
import { beforeEach, expect, it, vi } from 'vitest'
import { FeatureFlagsProvider } from '@/shared/model/features/feature-flags-context'
import { seenMachinesName } from '@/shared/model/machines/seen-machines'
import { ShellUserProvider } from '@/shared/model/shell-user-context'
import { ExternalDeviceDetailLoading, ExternalDeviceFrame, FrameFollowsDevice } from './device-detail-layout'
import type { ExternalDevice } from '@/shared/contracts/external-device'

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn() }))
const viewer = vi.hoisted(() => ({ mounted: vi.fn(), unmounted: vi.fn() }))
vi.mock('next/navigation', () => ({
  usePathname: vi.fn(),
  useSearchParams: vi.fn(),
  useParams: () => ({ id: ready.id }),
  useRouter: () => router
}))
vi.mock('../external-viewer/page-client', () => ({
  ExternalViewerPane: ({ staleLink, attachmentId }: { staleLink?: boolean; attachmentId?: string | null }) => {
    useEffect(() => {
      viewer.mounted()
      return viewer.unmounted
    }, [])
    return <div>{staleLink ? 'stale link' : `attachment ${attachmentId}`}</div>
  }
}))

const ready: ExternalDevice = {
  kind: 'external',
  id: '00000000-0000-4000-8000-000000000002',
  name: 'S25',
  ownerUserId: 'owner',
  transport: 'tcp',
  createdAt: '2026-01-01T12:00:00Z',
  remembered: true,
  rememberedUntil: null,
  unattendedConnect: false,
  connection: { state: 'ready', attemptId: null, attachmentId: 'a-1', failure: null, observedAt: null }
}
const offline: ExternalDevice = {
  ...ready,
  connection: { ...ready.connection, state: 'offline', attachmentId: null }
}

const at = (section: string, query = '') => {
  vi.mocked(usePathname).mockReturnValue(`/machines/external/${ready.id}${section}`)
  vi.mocked(useSearchParams).mockReturnValue(new URLSearchParams(query) as ReadonlyURLSearchParams)
}
const frame = (found = ready) => (
  <ExternalDeviceFrame
    device={ready}
    views={['overview', 'connection']}
    canUse
    canConnect
    canDisconnect={false}
    currentAttachment='a-1'
  >
    <FrameFollowsDevice device={found} />
  </ExternalDeviceFrame>
)

beforeEach(() => vi.clearAllMocks())

it('keeps the screen mounted while the section changes', () => {
  at('')
  const { rerender } = render(frame())
  expect(screen.getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page')

  at('/connection')
  rerender(frame())
  expect(screen.getByRole('link', { name: 'Connection' })).toHaveAttribute('aria-current', 'page')
  expect(viewer.mounted).toHaveBeenCalledOnce()
  expect(viewer.unmounted).not.toHaveBeenCalled()
  expect(router.refresh).not.toHaveBeenCalled()
})

it('reads the frame again when a section finds another connection', () => {
  at('/connection')
  render(frame(offline))
  expect(router.refresh).toHaveBeenCalledOnce()
})

it('opens no screen for a link to an earlier attachment', () => {
  at('', 'attachment=a-0')
  const { rerender } = render(frame())
  expect(screen.getByText('stale link')).toBeInTheDocument()

  at('', 'attachment=a-1')
  rerender(frame())
  expect(screen.getByText('attachment a-1')).toBeInTheDocument()
})

it('shows what a list knows of the device, and the tabs of the account, before the device is read', () => {
  at('')
  const client = new QueryClient()
  client.setQueryData(['seen', seenMachinesName, ''], { external: { external: { devices: [ready] } } })
  render(
    <QueryClientProvider client={client}>
      <ShellUserProvider user={{ id: 'owner', name: 'Ada', avatarDataUrl: null, isPlatformAdmin: true }}>
        <FeatureFlagsProvider manifest={null}>
          <ExternalDeviceDetailLoading />
        </FeatureFlagsProvider>
      </ShellUserProvider>
    </QueryClientProvider>
  )
  expect(screen.getAllByRole('heading', { level: 1, name: 'S25' })[0]).toBeVisible()
  const tabs = within(screen.getByRole('navigation', { name: 'Device sections' }))
  expect(tabs.getAllByRole('link').map(tab => tab.textContent)).toEqual(['Overview', 'Connection', 'Activity'])
  expect(tabs.getByRole('link', { name: 'Connection' })).toHaveAttribute(
    'href',
    `/machines/external/${ready.id}/connection`
  )
  expect(screen.queryByRole('button', { name: /disconnect/i })).toBeNull()
})
