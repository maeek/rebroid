import { fireEvent, screen } from '@testing-library/react'
import { createTranslator } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
import { renderWithLocale } from '@/test/i18n'
import { DockerInspectView } from './inspect/docker-inspect-view'
import { buildInspectTree } from './inspect/inspect-tree'
import { planNetworkDetach } from './network-detach/network-detach-plan'
import { buildNetworkTopology } from './network-topology/network-topology-model'
import { PlatformLabelsSection } from './platform-labels-section'

const polish = <
  N extends 'platformDetails.inspect.tree' | 'platformDetails.networkDetach' | 'platformDetails.topology'
>(
  namespace: N
) => createTranslator({ locale: 'pl', messages: loadMessages('pl'), namespace })

describe('platform details in Polish', () => {
  it('counts Rebroid labels with Polish plural forms', () => {
    renderWithLocale(
      <PlatformLabelsSection
        labels={Object.fromEntries(['a', 'b', 'c', 'd', 'e'].map(key => [`com.rebroid.${key}`, 'value']))}
        resource='network'
      />,
      'pl'
    )
    expect(screen.getByText('5 etykiet, których Rebroid używa do śledzenia tej sieci')).toBeInTheDocument()
  })

  it('counts inspect matches and summarises groups in Polish', () => {
    renderWithLocale(
      <DockerInspectView
        resource='image'
        value={{ Config: { Env: ['A=1', 'B=2'], User: 'root' }, Mounts: [{}, {}, {}] }}
      />,
      'pl'
    )
    expect(screen.getByText('2 pola')).toBeInTheDocument()
    expect(screen.getByText('3 elementy')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filtruj klucze i wartości' }), { target: { value: 'a' } })
    expect(screen.getByText(/^\d+ dopasowa/)).toBeInTheDocument()
  })

  it('names list items and placeholders in Polish', () => {
    const [list] = buildInspectTree(polish('platformDetails.inspect.tree'), { Mounts: [{ Source: '' }] })
    expect(list).toMatchObject({ key: 'Mounts', summary: '1 element' })
    expect(list?.kind === 'group' && list.children[0]?.key).toBe('Element 1')
  })

  it('explains a detach in Polish', () => {
    const plan = planNetworkDetach(polish('platformDetails.networkDetach'), {
      hostId: 'local',
      network: { id: 'network', name: 'media', driver: 'bridge', labels: {} },
      container: {
        id: 'container',
        shortId: 'container',
        names: ['jellyfin'],
        image: 'jellyfin/jellyfin',
        labels: {},
        managed: false,
        applicationId: null,
        applicationName: null,
        state: 'exited',
        networks: ['media', 'bridge']
      },
      remainingOnNetwork: 1
    })
    expect(plan).toEqual({
      kind: 'allowed',
      warnings: ['Po ponownym uruchomieniu nie dołączy z powrotem do tej sieci.']
    })
  })

  it('captions the network drawing in Polish', () => {
    const topology = buildNetworkTopology({
      t: polish('platformDetails.topology'),
      hostId: 'local',
      network: { id: 'net', name: 'media', driver: 'bridge', internal: false, subnets: [], gateways: ['10.0.0.1'] },
      containers: Array.from({ length: 13 }, (_, index) => ({
        id: `c${index}`,
        names: [`c${index}`],
        shortId: `c${index}`,
        state: 'running',
        applicationName: null,
        address: null
      }))
    })
    expect(topology.nodes.find(node => node.id === 'outbound')?.data).toMatchObject({
      title: 'Ruch wychodzący',
      detail: 'Przez hosta'
    })
    expect(topology.nodes.find(node => node.id === 'containers:more')?.data).toMatchObject({
      title: 'jeszcze 5 podłączonych'
    })
  })
})
