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
    composeService: 'gluetun',
    state: 'connected',
    stateReason: null,
    problem: null,
    egressNetworkName: 'rebroid-egress-5e0a1b2c3d4e',
    gatewayIp: '172.30.1.2',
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
    composeService: null,
    state: 'tunnel-down',
    stateReason:
      "The VPN container has no default route, so its tunnel is down or still connecting. Check the VPN container's logs; Rebroid reconnects devices when the tunnel is back.",
    problem: null,
    egressNetworkName: 'rebroid-egress-9f8e7d6c5b4a',
    gatewayIp: '172.30.2.2',
    lastExitIp: null,
    lastExitCountry: null,
    lastTestedAt: null,
    deviceCount: 0,
    createdAt,
    updatedAt: createdAt
  },
  {
    id: 'preview-gateway-surfshark',
    name: 'Surfshark',
    sourceType: 'container',
    containerName: 'torrents-surfshark-1',
    containerId: '79a09b7db1240000',
    composeService: 'surfshark',
    state: 'setup-required',
    stateReason:
      "Docker cannot attach network rebroid-egress-0809559347ac to torrents-surfshark-1 while its VPN tunnel is up: the tunnel's route 128.0.0.0/1 via 10.7.7.1 covers every address. Declare rebroid-egress-0809559347ac as an external network in torrents-surfshark-1's compose file and recreate the container, or stop torrents-surfshark-1, wait until this gateway shows Container stopped, and start it again: Rebroid attaches the network while the container is stopped.",
    problem: 'route-conflict',
    egressNetworkName: 'rebroid-egress-0809559347ac',
    gatewayIp: '172.23.0.2',
    lastExitIp: null,
    lastExitCountry: null,
    lastTestedAt: null,
    deviceCount: 1,
    createdAt,
    updatedAt: createdAt
  },
  {
    id: 'preview-gateway-mullvad',
    name: 'Mullvad',
    sourceType: 'container',
    containerName: 'mullvad',
    containerId: '0b84875820da0000',
    composeService: null,
    state: 'failed',
    stateReason:
      'Could not start the egress adapter: pull access denied for ghcr.io/maeek/rebroid/egress-adapter. Rebroid tries again in 40 seconds.',
    problem: null,
    egressNetworkName: 'rebroid-egress-1a2b3c4d5e6f',
    gatewayIp: '172.30.3.2',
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
          state: 'reconnecting',
          stateReason: 'Rebroid is attaching the VPN container to its egress network and starting the egress adapter.'
        }
        gateways = [...gateways, gateway]
        return settle(actionOk(gateway))
      },
      update: (id, input) => {
        gateways = gateways.map(gateway =>
          gateway.id === id
            ? {
                ...gateway,
                ...input,
                ...(input.containerName
                  ? {
                      state: 'reconnecting' as const,
                      stateReason: 'The egress adapter started. Waiting for its first health check.',
                      problem: null
                    }
                  : {})
              }
            : gateway
        )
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
                  'The gateway could not reach the exit IP service. Check that its container runs and its tunnel is up.',
                requestId: 'preview-request-1'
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
