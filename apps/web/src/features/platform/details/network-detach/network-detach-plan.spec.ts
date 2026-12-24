import { createTranslator } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
import {
  planNetworkDetach,
  type NetworkDetachContainer,
  type NetworkDetachNetwork,
  type NetworkDetachTarget
} from './network-detach-plan'

const network: NetworkDetachNetwork = { id: 'network-id', name: 'media', driver: 'bridge', labels: {} }
const t = createTranslator({ locale: 'en', messages: loadMessages('en'), namespace: 'platformDetails.networkDetach' })
const container: NetworkDetachContainer = {
  id: 'container-id',
  shortId: 'container',
  names: ['jellyfin'],
  image: 'jellyfin/jellyfin:latest',
  labels: {},
  managed: false,
  applicationId: null,
  applicationName: null,
  state: 'running',
  networks: ['media', 'bridge']
}

const target = (overrides: Partial<NetworkDetachTarget> = {}): NetworkDetachTarget => ({
  hostId: 'local',
  network,
  container,
  remainingOnNetwork: 1,
  ...overrides
})

describe('planNetworkDetach', () => {
  it('explains that a running container keeps running but loses the connection', () => {
    expect(planNetworkDetach(t, target({ remainingOnNetwork: 2 }))).toEqual({
      kind: 'allowed',
      warnings: ['Its connections through this network drop now. Processes inside keep running.']
    })
  })

  it('warns about the last network, Compose and the now removable network', () => {
    const plan = planNetworkDetach(
      t,
      target({
        container: {
          ...container,
          state: 'exited',
          networks: ['media'],
          labels: { 'com.docker.compose.project': 'media' }
        },
        remainingOnNetwork: 0
      })
    )
    expect(plan).toEqual({
      kind: 'allowed',
      warnings: [
        'It will not rejoin this network when it starts again.',
        'This is its only network, so it will have no network access until it is attached to one again.',
        'Docker Compose attaches it again the next time its project recreates the container.',
        'The network will be empty and can be removed afterwards.'
      ]
    })
  })

  it('sends device containers to their device', () => {
    expect(
      planNetworkDetach(
        t,
        target({
          network: { ...network, labels: { 'com.rebroid.managed': 'true', 'com.rebroid.component': 'network' } },
          container: { ...container, managed: true, applicationId: 'app 1', applicationName: 'Pixel' }
        })
      )
    ).toMatchObject({ kind: 'blocked', link: { label: 'Open machine', href: '/machines/android/app%201' } })
  })

  it('sends egress networks to the egress gateways page', () => {
    expect(
      planNetworkDetach(
        t,
        target({
          network: { ...network, labels: { 'com.rebroid.managed': 'true', 'com.rebroid.component': 'egress-network' } }
        })
      )
    ).toMatchObject({ kind: 'blocked', link: { href: '/admin/networking/egress-gateways' } })
  })

  it('refuses the container of a workspace without naming settings it lacks', () => {
    const labels = { 'com.rebroid.kind': 'container-workspace' }
    const workspace = { ...container, labels, managed: true, applicationId: 'one' }
    expect(planNetworkDetach(t, target({ container: workspace }))).toEqual({
      kind: 'blocked',
      reason: 'Rebroid manages this container and its networks, so it cannot be detached here.',
      link: { label: 'Open machine', href: '/machines/containers/one' }
    })
  })

  it('allows a stray container on a device network', () => {
    expect(
      planNetworkDetach(
        t,
        target({
          network: { ...network, labels: { 'com.rebroid.managed': 'true', 'com.rebroid.component': 'network' } }
        })
      ).kind
    ).toBe('allowed')
  })

  it.each([
    ['a Rebroid service', { image: 'ghcr.io/maeek/rebroid/display-sidecar:latest' }],
    ['a managed helper', { managed: true }]
  ])('refuses %s', (_label, override) => {
    expect(planNetworkDetach(t, target({ container: { ...container, ...override } })).kind).toBe('blocked')
  })

  it.each(['local', 'host-2'])('refuses the host network mode on host %s', hostId => {
    const hostNetwork = { ...network, name: 'host', driver: 'host' }
    expect(planNetworkDetach(t, target({ hostId, network: hostNetwork })).kind).toBe('blocked')
  })

  it.each([
    ['a device container', { container: { ...container, managed: true, applicationId: 'app 1' } }],
    [
      'an egress network',
      { network: { ...network, labels: { 'com.rebroid.managed': 'true', 'com.rebroid.component': 'egress-network' } } }
    ]
  ])('links to nothing here for %s of another host, which refuses it itself', (_label, overrides) => {
    expect(planNetworkDetach(t, target({ hostId: 'host-2', ...overrides }))).toEqual({
      kind: 'allowed',
      warnings: ['Its connections through this network drop now. Processes inside keep running.']
    })
  })
})
