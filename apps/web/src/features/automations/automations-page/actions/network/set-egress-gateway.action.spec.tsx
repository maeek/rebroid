import { useState } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { listEgressGatewayOptionsAction } from '@/server/orchestrator/egress-gateways/options-actions'
import { setEgressGatewayAction } from './set-egress-gateway.action'
import type { EgressGatewayOption } from '@/shared/contracts/egress-gateways'

vi.mock('@/server/orchestrator/egress-gateways/options-actions', () => ({
  listEgressGatewayOptionsAction: vi.fn()
}))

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
  it('shows the chosen gateway and when the step finishes', async () => {
    renderEditor({ gateway: 'Sweden VPN', waitForExitIpChange: true })

    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Internet route' })).toHaveTextContent('Sweden VPN')
    )
    expect(screen.getByText('The exit IP has changed')).toBeVisible()
    expect(screen.getByText(/returns to its previous route when the run ends/)).toBeVisible()
  })
})
