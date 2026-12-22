import { createTranslator } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
import { planNetworkDetach, type NetworkDetachContainer, type NetworkDetachNetwork } from './network-detach-plan'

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

describe('planNetworkDetach', () => {
  it('explains that a running container keeps running but loses the connection', () => {
    expect(planNetworkDetach(t, network, container, 2)).toEqual({
      kind: 'allowed',
      warnings: ['Its connections through this network drop now. Processes inside keep running.']
    })
  })

  it('warns about the last network, Compose and the now removable network', () => {
    const plan = planNetworkDetach(
      t,
      network,
      {
        ...container,
        state: 'exited',
        networks: ['media'],
        labels: { 'com.docker.compose.project': 'media' }
      },
      0
    )
    expect(plan).toEqual({
      kind: 'allowed',
      warnings: [
        'It will not rejoin this network when it starts again.',
        'This is its only network, so it will have no network access until it is attached to one again.',
        'Docker Compose attaches it again the next time its project recreates the container.',
        'No containers will be left on this network, so you can remove it afterwards.'
      ]
    })
  })

  it('sends device containers to their device', () => {
    expect(
      planNetworkDetach(
        t,
        { ...network, labels: { 'com.rebroid.managed': 'true', 'com.rebroid.component': 'network' } },
        { ...container, managed: true, applicationId: 'app 1', applicationName: 'Pixel' },
        1
      )
    ).toMatchObject({ kind: 'blocked', link: { label: 'Open device', href: '/machines/android/app%201' } })
  })

  it('sends egress networks to the egress gateways page', () => {
    expect(
      planNetworkDetach(
        t,
        { ...network, labels: { 'com.rebroid.managed': 'true', 'com.rebroid.component': 'egress-network' } },
        container,
        1
      )
    ).toMatchObject({ kind: 'blocked', link: { href: '/admin/networking/egress-gateways' } })
  })

  it('allows a stray container on a device network', () => {
    expect(
      planNetworkDetach(
        t,
        { ...network, labels: { 'com.rebroid.managed': 'true', 'com.rebroid.component': 'network' } },
        container,
        1
      ).kind
    ).toBe('allowed')
  })

  it.each([
    ['a Rebroid service', { image: 'ghcr.io/maeek/rebroid/display-sidecar:latest' }],
    ['a managed helper', { managed: true }]
  ])('refuses %s', (_label, override) => {
    expect(planNetworkDetach(t, network, { ...container, ...override }, 1).kind).toBe('blocked')
  })

  it('refuses the host network mode', () => {
    expect(planNetworkDetach(t, { ...network, name: 'host', driver: 'host' }, container, 0).kind).toBe('blocked')
  })
})
