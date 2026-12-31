import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { getBff, sendBff } from '@/lib/http/bff'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { ConnectionDiagnostics } from './connection-diagnostics'
import type { RemoteDesktopCheck } from '@rebroid/core/contracts/remote-desktops'

vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))

const route = '/api/bff/remote-desktops/one'
const check = (part: Partial<RemoteDesktopCheck>): RemoteDesktopCheck => ({
  checkedAt: '2026-12-30T10:00:00.000Z',
  problem: null,
  steps: [],
  connectMs: null,
  server: null,
  algorithms: null,
  fingerprint: null,
  ...part
})
const run = async (result: RemoteDesktopCheck) => {
  vi.mocked(sendBff).mockResolvedValue(result)
  render(
    <TooltipProvider>
      <ConnectionDiagnostics
        route={route}
        protocol='ssh'
        pinned={null}
      />
    </TooltipProvider>,
    { wrapper: QueryClientWrapper }
  )
  fireEvent.click(screen.getByRole('button', { name: 'Run check' }))
  await screen.findByRole('status')
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getBff).mockResolvedValue({ attempts: [] })
})

describe('ConnectionDiagnostics', () => {
  it('says at which step the connection fails and why, and leaves out steps it does not need', async () => {
    await run(
      check({
        problem: 'remote_connection_refused',
        steps: [
          { step: 'name', state: 'skipped' },
          { step: 'address', state: 'passed' },
          { step: 'port', state: 'failed' },
          { step: 'protocol', state: 'skipped' },
          { step: 'identity', state: 'skipped' }
        ]
      })
    )
    const steps = within(screen.getByRole('region', { name: 'Connection check' })).getAllByRole('listitem')
    expect(steps.map(({ textContent }) => textContent)).toEqual([
      'Check that Rebroid is allowed to connect · Passed',
      expect.stringMatching(/^Connect to the port · Failed.*nothing accepts connections on this port/),
      'Get an answer over SSH · Not checked',
      'Compare the host key · Not checked'
    ])
  })

  it('names the ways to sign in that the server accepts after a refused sign-in', async () => {
    vi.mocked(getBff).mockResolvedValue({
      attempts: [{ at: '2026-12-30T10:00:00.000Z', problem: 'sign_in_refused', methods: ['publickey'] }]
    })
    await run(check({}))
    expect(await screen.findByText('Sign-in methods the server accepts: publickey')).toBeInTheDocument()
  })
})
