import { describe, expect, it } from 'vitest'
import { previewCatalog as catalog } from '../preview-data'
import { previewGroups, previewTemplates } from './preview-data'
import {
  addLocalNetworks,
  draftOf,
  draftProblems,
  newDraft,
  refusedFields,
  requestOf,
  variableProblems,
  withImage,
  type TemplateDraft
} from './template-draft'

const browser = { source: 'catalogue', id: 'browser' } as const
const desktop = { source: 'catalogue', id: 'desktop' } as const
const draft = (patch: Partial<TemplateDraft> = {}) => ({ ...newDraft(catalog, browser), ...patch })

describe('changing the image', () => {
  it('leaves what was typed', () => {
    expect(withImage(draft({ name: 'Research', memoryGib: '3' }), desktop, catalog)).toMatchObject({
      name: 'Research',
      memoryGib: '3',
      cpus: '1'
    })
  })
})

describe('what keeps a draft from being saved', () => {
  it('says it for each variable', () => {
    expect(
      variableProblems([
        { name: 'LANG', value: 'pl' },
        { name: 'SELKIES_PORT', value: '1' },
        { name: 'LANG', value: 'en' },
        { name: '', value: '' },
        { name: '', value: 'lost' }
      ])
    ).toEqual([null, 'variableReserved', 'variableTwice', null, 'variableName'])
  })
})

describe('the request', () => {
  const settings = (patch: Partial<TemplateDraft>) => requestOf(draft(patch), catalog).settings

  it('has no gateway without internet', () => {
    expect(settings({ access: 'approved', egressGatewayId: 'gateway' }).network).toEqual({
      internet: false,
      localNetworks: [],
      allLocalNetworks: false,
      egressGatewayId: null
    })
  })
})

describe('a saved template', () => {
  it('comes back as it was sent', () => {
    const template = { ...previewTemplates[1], color: 'teal' as const }
    expect(requestOf(draftOf(template, catalog, previewGroups), catalog)).toEqual({
      name: template.name,
      description: template.description,
      color: 'teal',
      enabled: true,
      image: browser,
      home: 'temporary',
      containersPerUser: 1,
      audience: 'groups',
      groupIds: ['group-office', 'group-school'],
      servers: ['local'],
      settings: template.management!.settings
    })
  })

  it('opens with defaults when its settings cannot be read', () => {
    expect(draftOf(previewTemplates[2], catalog, previewGroups)).toMatchObject({
      image: { source: 'own', reference: 'registry.example.com/accounting/desktop:2026.12' },
      access: 'internet',
      idleStop: 'deployment',
      memoryGib: '2'
    })
  })
})

it('puts what the server refused beside its field', () => {
  expect(
    refusedFields({
      'settings.memoryMb': ['Too large.'],
      'settings.environment.0.name': ['Reserved.'],
      'settings.network.localNetworks': ['Overlaps.', 'Again.'],
      other: ['Unknown.']
    })
  ).toEqual({ memoryGib: 'Too large.', environment: 'Reserved.', localNetworks: 'Overlaps.' })
})

it.each<[string, Partial<TemplateDraft>, string | undefined]>([
  ['no server', { servers: [] }, 'serversMissing'],
  [
    'a gateway, and not the server that it is on',
    { servers: ['lab'], egressGatewayId: 'vpn' },
    'serversWithoutGateway'
  ],
  ['a gateway on any server', { servers: null, egressGatewayId: 'vpn' }, undefined]
])('checks the servers of a workspace with %s', (_, changes, problem) => {
  expect(draftProblems(draft(changes), catalog).servers).toBe(problem)
})

describe('local addresses', () => {
  it('adds several at once, each in its plain form', () => {
    expect(addLocalNetworks(['10.0.0.0/8'], '192.168.1.7/24, 10.0.0.0/8 172.16.0.5')).toEqual({
      networks: ['10.0.0.0/8', '192.168.1.7/24', '172.16.0.5/32']
    })
  })

  it.each([
    ['', 'empty'],
    ['printer', 'invalid'],
    ['8.8.8.8', 'notLocal'],
    ['10.0.0.0/8', 'listed']
  ])('refuses "%s"', (text, code) => {
    expect(addLocalNetworks(['10.0.0.0/8'], text)).toMatchObject({ problem: { code } })
  })
})
