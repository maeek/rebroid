import { useEffect } from 'react'
import { render, screen } from '@testing-library/react'
import { usePathname, useSearchParams, type ReadonlyURLSearchParams } from 'next/navigation'
import { beforeEach, expect, it, vi } from 'vitest'
import { ExternalDeviceFrame, FrameFollowsDevice } from './device-detail-layout'
import type { ExternalDevice } from '@/shared/contracts/external-device'

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn() }))
const viewer = vi.hoisted(() => ({ mounted: vi.fn(), unmounted: vi.fn() }))
vi.mock('next/navigation', () => ({
  usePathname: vi.fn(),
  useSearchParams: vi.fn(),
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
