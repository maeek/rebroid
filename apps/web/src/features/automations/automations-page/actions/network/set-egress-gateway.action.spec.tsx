import { useState } from 'react'
import { render, renderHook, screen, waitFor } from '@testing-library/react'
import { useTranslations } from 'next-intl'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { listEgressGatewayOptionsAction } from '@/server/orchestrator/egress-gateways/options-actions'
import { normalizeActionInput, summarizeActionInput } from '../action-registry'
import { setEgressGatewayAction } from './set-egress-gateway.action'
import type { EgressGatewayOption } from '@/shared/contracts/egress-gateways'

vi.mock('@/server/orchestrator/egress-gateways/options-actions', () => ({
  listEgressGatewayOptionsAction: vi.fn()
}))

const englishActionTranslator = () => renderHook(() => useTranslations('automationActions')).result.current

const gateways: EgressGatewayOption[] = [
  { id: 'gw-se', name: 'Sweden VPN', state: 'connected' },
  { id: 'gw-de', name: 'Germany VPN', state: 'tunnel-down' }
]

const renderEditor = (initial: Record<string, unknown>) => {
  const Editor = () => {
    const [input, setInput] = useState(initial)
    return (
      <setEgressGatewayAction.Editor
        commands={[]}
        input={input}
        uiState={{}}
        patchInput={patch => setInput(current => ({ ...current, ...patch }))}
        replaceInput={setInput}
        patchUiState={vi.fn()}
      />
    )
  }
  return render(<Editor />)
}

beforeEach(() => {
  vi.mocked(listEgressGatewayOptionsAction).mockResolvedValue({ ok: true, data: gateways, requestId: 'r' })
})

describe('Set egress gateway action', () => {
  it('defaults to Direct and summarizes the route', () => {
    expect(setEgressGatewayAction.defaultInput()).toEqual({ gateway: null, waitForExitIpChange: false })
    const t = englishActionTranslator()
    expect(summarizeActionInput(t, 'android.network.setEgressGateway', { gateway: null })).toBe(
      'Route Direct for this run'
    )
    expect(
      summarizeActionInput(t, 'android.network.setEgressGateway', {
        gateway: 'Sweden VPN',
        waitForExitIpChange: true
      })
    ).toBe('Route through Sweden VPN, then wait for a new exit IP')
  })

  it('never asks to wait for a new exit IP when routing Direct', () => {
    expect(
      normalizeActionInput('android.network.setEgressGateway', { gateway: '  ', waitForExitIpChange: true })
    ).toEqual({ gateway: null, waitForExitIpChange: false })
    expect(normalizeActionInput('android.network.setEgressGateway', { gateway: { $input: 'country' } })).toEqual({
      gateway: { $input: 'country' }
    })
  })

  it('shows the chosen gateway and when the step finishes', async () => {
    renderEditor({ gateway: 'Sweden VPN', waitForExitIpChange: true })

    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Internet route' })).toHaveTextContent('Sweden VPN')
    )
    expect(screen.getByText('The exit IP has changed')).toBeVisible()
    expect(screen.getByText(/returns to its previous route when the run ends/)).toBeVisible()
  })

  it('hides the exit IP option for Direct', async () => {
    renderEditor({ gateway: null, waitForExitIpChange: false })

    await waitFor(() => expect(listEgressGatewayOptionsAction).toHaveBeenCalled())
    expect(screen.getByRole('combobox', { name: 'Internet route' })).toHaveTextContent('Direct')
    expect(screen.queryByText('Finish when')).not.toBeInTheDocument()
  })

  it('flags a gateway this server does not have and one that is down', async () => {
    const { unmount } = renderEditor({ gateway: 'Atlantis' })
    expect(await screen.findByText(/No egress gateway is named “Atlantis”/)).toBeVisible()
    unmount()

    renderEditor({ gateway: 'gw-de' })
    expect(await screen.findByText(/Germany VPN is tunnel down/)).toBeVisible()
  })

  it('explains why the gateways could not be listed', async () => {
    vi.mocked(listEgressGatewayOptionsAction).mockResolvedValue({
      ok: false,
      error: { message: 'You do not have permission to use egress gateways.', code: 'forbidden', requestId: 'r' },
      requestId: 'r'
    })
    renderEditor({ gateway: null })

    expect(await screen.findByText(/You do not have permission to use egress gateways\. Reference: r/)).toBeVisible()
  })
})
