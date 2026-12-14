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
    composeNetworks: [{ name: 'default', external: false }],
    keepAttached: true,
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
    composeNetworks: [],
    keepAttached: false,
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
    composeNetworks: [{ name: 'network0', external: false }],
    keepAttached: false,
    state: 'setup-required',
    stateReason:
      "Docker cannot attach network rebroid-egress-0809559347ac to torrents-surfshark-1 while its VPN tunnel is up: the tunnel's route 128.0.0.0/1 covers every address. Use Attach for me: Rebroid adjusts the tunnel's routes for a moment to attach the network, without restarting anything. Docker keeps the network attached across restarts; recreating the container drops it unless Keep attached is on.",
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
    composeNetworks: [],
    keepAttached: false,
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

/** Containers that use `network_mode: service:surfshark`, as in a typical torrent stack. */
const surfsharkDependents = [
  { id: 'preview-transmission', name: 'torrents-transmission-1', running: true },
  { id: 'preview-sonarr', name: 'torrents-sonarr-1', running: true },
  { id: 'preview-radarr', name: 'torrents-radarr-1', running: true },
  { id: 'preview-prowlarr', name: 'torrents-prowlarr-1', running: false }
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
  /** `attach-restart`: attaching without a restart fails, so the dialog offers the restart. */
  variant?: 'ready' | 'unavailable' | 'empty' | 'loading' | 'attach-restart'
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
    const connected = (id: string, changes: Partial<EgressGateway> = {}) => {
      gateways = gateways.map(gateway =>
        gateway.id === id
          ? {
              ...gateway,
              ...changes,
              state: 'reconnecting' as const,
              stateReason: 'The egress adapter started. Waiting for its first health check.',
              problem: null
            }
          : gateway
      )
      return gateways.find(gateway => gateway.id === id)!
    }
    return {
      list: () => settle(actionOk(list())),
      attachPlan: id => {
        const gateway = gateways.find(item => item.id === id)!
        return settle(
          actionOk({
            containerName: gateway.containerName,
            containerFound: true,
            containerRunning: true,
            attached: gateway.problem !== 'route-conflict',
            routeConflict: gateway.problem === 'route-conflict',
            dependents: id === 'preview-gateway-surfshark' ? surfsharkDependents : [],
            egressNetworkName: gateway.egressNetworkName,
            networkProblem:
              id === 'preview-gateway-mullvad'
                ? `Network ${gateway.egressNetworkName} has no fixed subnet, so the gateway address can change.`
                : null
          })
        )
      },
      attach: (id, input) => {
        const gateway = gateways.find(item => item.id === id)!
        if (variant === 'attach-restart' && !input.restart)
          return settle(
            actionOk({
              status: 'restart-needed' as const,
              message:
                `Rebroid could not attach ${gateway.containerName} without a restart: Docker still refused network ` +
                `${gateway.egressNetworkName}: the tunnel added a route back. Its tunnel routes are as they were. ` +
                'Attach with a restart instead.'
            })
          )
        const updated = connected(id, input.keepAttached === undefined ? {} : { keepAttached: input.keepAttached })
        return settle(
          actionOk({
            status: 'done' as const,
            result: input.restart
              ? {
                  gateway: updated,
                  method: 'restart' as const,
                  restarted: ['torrents-transmission-1', 'torrents-sonarr-1'],
                  notRestarted: [{ name: 'torrents-radarr-1', reason: 'Container is paused.' }]
                }
              : { gateway: updated, method: 'route-split' as const, restarted: [], notRestarted: [] }
          })
        )
      },
      rebuild: (id, input) => {
        const gateway = gateways.find(item => item.id === id)!
        if (variant === 'attach-restart' && gateway.problem === 'route-conflict' && !input.allowRestart)
          return settle(
            actionOk({
              status: 'restart-needed' as const,
              message:
                `Rebroid could not attach ${gateway.containerName} without a restart: the tunnel added a route back. ` +
                `Its tunnel routes are as they were. Rebuild again and let Rebroid restart ${gateway.containerName}.`
            })
          )
        const method = gateway.problem === 'route-conflict' ? ('route-split' as const) : ('none' as const)
        return settle(
          actionOk({
            status: 'done' as const,
            result: { gateway: connected(id), method, restarted: [], notRestarted: [] }
          })
        )
      },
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
