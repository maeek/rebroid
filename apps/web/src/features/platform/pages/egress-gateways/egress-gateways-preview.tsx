'use client'

import { useState } from 'react'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { EgressGatewaysPageClient } from './page-client'
import type { EgressGatewaysApi } from './egress-gateways-api'
import type { EgressGateway, EgressGatewayList } from '@/shared/contracts/egress-gateways'

const createdAt = '2026-12-13T09:00:00.000Z'

const previewGateways: EgressGateway[] = [
  {
    id: 'preview-gateway-se',
    name: 'Sweden VPN',
    sourceType: 'container',
    containerName: 'gluetun-se',
    containerId: 'c0ffee00c0ffee00',
    state: 'connected',
    lastExitIp: '185.65.134.1',
    lastExitCountry: 'SE',
    lastTestedAt: '2026-12-12T09:30:00.000Z',
    deviceCount: 2,
    createdAt,
    updatedAt: createdAt
  },
  {
    id: 'preview-gateway-nl',
    name: 'Netherlands',
    sourceType: 'container',
    containerName: 'gluetun-nl',
    containerId: 'beef0000beef0000',
    state: 'tunnel-down',
    lastExitIp: null,
    lastExitCountry: null,
    lastTestedAt: null,
    deviceCount: 0,
    createdAt,
    updatedAt: createdAt
  }
]

const previewRoutedDevices = [
  { id: 'preview-signal', name: 'Signal' },
  { id: 'preview-wallet', name: 'Wallet' }
]

const settle = <T,>(value: T) => new Promise<T>(resolve => setTimeout(() => resolve(value), 250))

/** The Egress gateways page against an in-memory server, for the e2e fixture route. */
export const EgressGatewaysPreview = ({
  variant = 'ready'
}: {
  variant?: 'ready' | 'unavailable' | 'empty' | 'loading'
}) => {
  const [api] = useState<EgressGatewaysApi>(() => {
    let gateways = variant === 'empty' ? [] : previewGateways
    const available = variant !== 'unavailable'
    const list = (): EgressGatewayList => ({
      availability: available
        ? { available: true, reason: null }
        : { available: false, reason: 'The firewall agent cannot route through egress gateways on this host.' },
      gateways
    })
    return {
      list: () => settle(actionOk(list())),
      candidates: () =>
        settle(
          actionOk({
            containers: [
              { id: 'preview-container-de', name: 'gluetun-de', image: 'qmcgaw/gluetun:v3', state: 'running' },
              { id: 'preview-container-wg', name: 'wireguard-office', image: 'linuxserver/wireguard', state: 'running' }
            ]
          })
        ),
      create: input => {
        const gateway: EgressGateway = {
          ...previewGateways[1],
          id: `preview-gateway-${input.containerName}`,
          name: input.name,
          containerName: input.containerName,
          state: 'reconnecting'
        }
        gateways = [...gateways, gateway]
        return settle(actionOk(gateway))
      },
      rename: (id, name) => {
        gateways = gateways.map(gateway => (gateway.id === id ? { ...gateway, name } : gateway))
        return settle(actionOk(gateways.find(gateway => gateway.id === id)!))
      },
      remove: id => {
        const gateway = gateways.find(item => item.id === id)
        if (gateway?.deviceCount)
          return settle(
            actionError({
              code: 'conflict',
              status: 409,
              message: `Set these devices to Direct or another gateway before deleting ${gateway.name}.`,
              devices: previewRoutedDevices
            })
          )
        gateways = gateways.filter(item => item.id !== id)
        return settle(actionOk(undefined))
      },
      test: id =>
        settle(
          id === 'preview-gateway-nl'
            ? actionError({
                code: 'upstream_unavailable',
                message:
                  'The gateway could not reach the exit IP service. Check that its container runs and its tunnel is up.'
              })
            : actionOk({ exitIp: '185.65.134.7', country: 'SE', testedAt: new Date().toISOString() })
        )
    }
  })
  if (variant === 'loading') return <EgressGatewaysPageClient loading />
  return (
    <EgressGatewaysPageClient
      initialList={{
        availability:
          variant === 'unavailable'
            ? { available: false, reason: 'The firewall agent cannot route through egress gateways on this host.' }
            : { available: true, reason: null },
        gateways: variant === 'empty' ? [] : previewGateways
      }}
      api={api}
    />
  )
}
