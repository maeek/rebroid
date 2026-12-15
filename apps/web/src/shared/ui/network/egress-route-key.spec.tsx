import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderWithLocale } from '@/test/i18n'
import { EgressRouteKey } from './egress-route-key'

const route = { gatewayId: 'gw', gatewayName: 'Sweden VPN', state: 'container-stopped' } as const

describe('EgressRouteKey', () => {
  it('names the gateway and its state', () => {
    render(<EgressRouteKey route={route} />)
    expect(screen.getByRole('img', { name: 'Internet through Sweden VPN · Container stopped' })).toBeVisible()
  })

  it('names the state in the active language but keeps the gateway name as entered', () => {
    renderWithLocale(<EgressRouteKey route={route} />, 'pl')
    expect(screen.getByRole('img', { name: 'Internet przez Sweden VPN · Kontener zatrzymany' })).toBeVisible()
  })
})
