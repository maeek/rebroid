import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderWithLocale } from '@/test/i18n'
import { HostReadStatusNotices } from './host-read-status-notices'
import type { HostReadStatus } from '@/shared/contracts/virtual-machines'

const host = (overrides: Partial<HostReadStatus>): HostReadStatus => ({
  hostId: 'lab-2',
  name: 'lab-2',
  kind: 'agent',
  state: 'connected',
  available: true,
  stale: false,
  refreshedAt: '2026-12-17T14:02:00Z',
  ...overrides
})

describe('HostReadStatusNotices', () => {
  it('renders nothing for hosts that are current', () => {
    const { container } = render(<HostReadStatusNotices hosts={[host({})]} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('renders nothing for a disabled host that was never read', () => {
    const { container } = render(
      <HostReadStatusNotices hosts={[host({ state: 'disabled', available: false, refreshedAt: null })]} />
    )
    expect(container).toBeEmptyDOMElement()
  })

  it('says a stale unreachable host is unreachable and when its states are from', () => {
    render(<HostReadStatusNotices hosts={[host({ state: 'unreachable', stale: true })]} />)
    const notice = screen.getByRole('status')
    expect(notice).toHaveTextContent('Host lab-2 is unreachable. States are from 14:02.')
    expect(notice).toHaveAttribute('data-tone', 'warning')
  })

  it('says a host that was never read is connecting rather than showing an empty list', () => {
    render(<HostReadStatusNotices hosts={[host({ state: 'connecting', available: false, refreshedAt: null })]} />)
    const notice = screen.getByRole('status')
    expect(notice).toHaveTextContent('Host lab-2 is connecting. Its machines are not known yet.')
    expect(notice).toHaveAttribute('data-tone', 'info')
  })

  it('says an unavailable unreachable host has no known machines', () => {
    render(<HostReadStatusNotices hosts={[host({ state: 'unreachable', available: false, refreshedAt: null })]} />)
    expect(screen.getByRole('status')).toHaveTextContent('Host lab-2 is unreachable. Its machines are not known yet.')
  })

  it('marks a changed host key as an alert', () => {
    render(<HostReadStatusNotices hosts={[host({ kind: 'ssh', state: 'host-key-changed', stale: true })]} />)
    expect(screen.getByRole('alert')).toHaveTextContent('The key of host lab-2 changed. States are from 14:02.')
  })

  it('says a host without an agent is waiting for it', () => {
    const { rerender } = render(
      <HostReadStatusNotices hosts={[host({ state: 'not-enrolled', available: false, refreshedAt: null })]} />
    )
    expect(screen.getByRole('status')).toHaveTextContent(
      'Host lab-2 is waiting for its agent. Its machines are not known yet.'
    )
    expect(screen.getByRole('status')).toHaveAttribute('data-tone', 'info')
    rerender(<HostReadStatusNotices hosts={[host({ state: 'not-enrolled', stale: true })]} />)
    expect(screen.getByRole('status')).toHaveTextContent('Host lab-2 is waiting for its agent. States are from 14:02.')
  })

  it('falls back to the unknown wording when a stale host has no read time', () => {
    render(<HostReadStatusNotices hosts={[host({ state: 'unreachable', stale: true, refreshedAt: null })]} />)
    expect(screen.getByRole('status')).toHaveTextContent('Its machines are not known yet.')
  })

  it('shows one notice per host that needs one', () => {
    render(
      <HostReadStatusNotices
        hosts={[
          host({ hostId: 'a', name: 'a' }),
          host({ hostId: 'b', name: 'b', state: 'unreachable', stale: true }),
          host({ hostId: 'c', name: 'c', state: 'unsupported', available: false, refreshedAt: null })
        ]}
      />
    )
    expect(screen.getAllByRole('status')).toHaveLength(2)
  })

  it('speaks Polish', () => {
    renderWithLocale(<HostReadStatusNotices hosts={[host({ state: 'unreachable', stale: true })]} />, 'pl')
    expect(screen.getByRole('status')).toHaveTextContent('Host lab-2 jest nieosiągalny. Stany z 14:02.')
  })
})
