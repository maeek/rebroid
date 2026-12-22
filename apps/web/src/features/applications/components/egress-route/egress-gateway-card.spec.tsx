import { useState } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { actionOk } from '@/shared/actions/action-result'
import { EgressGatewayCard } from './egress-gateway-card'
import { EgressRouteApiProvider, type EgressRouteApi } from './egress-route-api'
import type { EgressGateway, EgressGatewayOption } from '@/shared/contracts/egress-gateways'
import type { EgressGatewayCreateApi } from '@/shared/ui/network/add-egress-gateway-dialog'

vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))
vi.mock('@/server/orchestrator/applications/actions/configuration/egress-route-actions', () => ({
  setEgressRouteAction: vi.fn()
}))
vi.mock('@/server/orchestrator/egress-gateways/options-actions', () => ({ listEgressGatewayOptionsAction: vi.fn() }))
vi.mock('@/server/orchestrator/egress-gateways/actions', () => ({
  listEgressGatewayCandidatesAction: vi.fn(),
  createEgressGatewayAction: vi.fn()
}))

const sweden: EgressGatewayOption = { id: 'gw-se', name: 'Sweden VPN', state: 'connected' }

const created = (name: string, containerName: string): EgressGateway => ({
  id: 'gw-de',
  name,
  sourceType: 'container',
  containerName,
  containerId: 'c1',
  composeService: null,
  composeNetworks: [],
  keepAttached: false,
  state: 'reconnecting',
  stateReason: null,
  problem: null,
  egressNetworkName: 'rebroid-egress-de',
  gatewayIp: null,
  lastExitIp: null,
  lastExitCountry: null,
  lastTestedAt: null,
  deviceCount: 0,
  createdAt: '2026-12-13T09:00:00.000Z',
  updatedAt: '2026-12-13T09:00:00.000Z'
})

const addGatewayApi = (): EgressGatewayCreateApi => ({
  candidates: vi.fn(() =>
    Promise.resolve(
      actionOk({ containers: [{ id: 'c1', name: 'gluetun-de', image: 'qmcgaw/gluetun:latest', state: 'running' }] })
    )
  ),
  create: vi.fn(input => Promise.resolve(actionOk(created(input.name, input.containerName))))
})

const routeApi = (addGateway?: EgressGatewayCreateApi): EgressRouteApi => ({
  listOptions: vi.fn(() => Promise.resolve(actionOk([sweden]))),
  setRoute: vi.fn(),
  addGateway
})

/** Fills the add dialog and submits it. */
const addGermany = async () => {
  const dialog = await screen.findByRole('dialog', { name: 'Add egress gateway' })
  fireEvent.change(within(dialog).getByRole('textbox', { name: /^Name/ }), { target: { value: 'Germany' } })
  const picker = await within(dialog).findByRole('combobox', { name: /^Container/ })
  await waitFor(() => expect(picker).not.toHaveAttribute('data-disabled'))
  fireEvent.click(picker)
  const option = await screen.findByRole('option', { name: /gluetun-de/ })
  fireEvent.pointerDown(option)
  fireEvent.click(option)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add gateway' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add egress gateway' })).toBeNull())
}

const Card = ({ options, onRetry }: { options: EgressGatewayOption[]; onRetry?: () => void }) => {
  const [value, setValue] = useState('')
  return (
    <EgressGatewayCard
      value={value}
      options={options}
      canManageGateways
      onRetry={onRetry}
      onValueChange={setValue}
    />
  )
}

beforeEach(() => vi.clearAllMocks())

describe('EgressGatewayCard', () => {
  it('adds the first gateway in place and selects it', async () => {
    const add = addGatewayApi()
    const onRetry = vi.fn()
    render(
      <EgressRouteApiProvider value={routeApi(add)}>
        <Card
          options={[]}
          onRetry={onRetry}
        />
      </EgressRouteApiProvider>
    )
    expect(screen.getByText('No egress gateways yet')).toBeVisible()
    expect(screen.queryByRole('link', { name: 'Add gateway' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Add gateway' }))
    await addGermany()

    expect(add.create).toHaveBeenCalledWith({ name: 'Germany', containerName: 'gluetun-de' })
    expect(await screen.findByText('Germany')).toBeVisible()
    expect(screen.getByText('Reconnecting')).toBeVisible()
    // The caller reads its options again, so the new gateway stays listed.
    expect(onRetry).toHaveBeenCalledOnce()
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Germany added' }))
  })

  it('adds a gateway from the Choose menu', async () => {
    render(
      <EgressRouteApiProvider value={routeApi(addGatewayApi())}>
        <Card options={[sweden]} />
      </EgressRouteApiProvider>
    )
    fireEvent.click(screen.getByRole('button', { name: 'Choose gateway' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Add gateway' }))
    await addGermany()

    expect(await screen.findByText('Germany')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Change gateway' })).toBeVisible()
  })

  it('links to the gateway list when it cannot add in place', () => {
    render(
      <EgressRouteApiProvider value={routeApi()}>
        <Card options={[]} />
      </EgressRouteApiProvider>
    )
    expect(screen.getByRole('link', { name: 'Add gateway' })).toHaveAttribute(
      'href',
      '/admin/networking/egress-gateways'
    )
  })
})
