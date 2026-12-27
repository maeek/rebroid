import { describe, expect, it } from 'vitest'
import { previewCatalog as catalog } from '../preview-data'
import { previewGroups, previewSettings, previewTemplates } from './preview-data'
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
const problems = (patch: Partial<TemplateDraft>) => draftProblems(draft(patch), catalog)

describe('a new template', () => {
  it('can be saved as it starts, with the name and the size of its image', () => {
    const fresh = draft()
    expect(draftProblems(fresh, catalog)).toEqual({})
    expect(requestOf(fresh, catalog)).toEqual({
      name: 'Chromium',
      description: '',
      color: null,
      enabled: true,
      image: browser,
      home: 'kept',
      containersPerUser: 1,
      audience: 'everyone',
      groupIds: [],
      settings: previewSettings
    })
  })

  it('needs a name and a reference for an own image', () => {
    const own = newDraft(catalog, { source: 'own', reference: '' })
    expect(draftProblems(own, catalog)).toEqual({ name: 'nameTooShort', image: 'imageReference' })
  })

  it('starts no larger than this deployment allows', () => {
    const small = { ...catalog, limits: { ...catalog.limits, maxMemoryMb: 1024, maxCpus: 0.5 } }
    const fresh = newDraft(small, desktop)
    expect(fresh).toMatchObject({ memoryGib: '1', cpus: '0.5' })
    expect(draftProblems(fresh, small)).toEqual({})
  })
})

describe('changing the image', () => {
  it('brings its name and size along', () => {
    expect(withImage(draft(), desktop, catalog)).toMatchObject({
      image: desktop,
      name: 'Debian Xfce',
      memoryGib: '4',
      cpus: '2'
    })
  })

  it('leaves what was typed', () => {
    expect(withImage(draft({ name: 'Research', memoryGib: '3' }), desktop, catalog)).toMatchObject({
      name: 'Research',
      memoryGib: '3',
      cpus: '1'
    })
  })
})

describe('what keeps a draft from being saved', () => {
  it.each([
    [{ name: ' a ' }, { name: 'nameTooShort' }],
    [{ image: { source: 'catalogue', id: 'gone' } }, { image: 'imageUnknown' }],
    [{ memoryGib: '64' }, { memoryGib: 'outOfRange' }],
    [{ cpus: '' }, { cpus: 'outOfRange' }],
    [{ containersPerUser: '1.5' }, { containersPerUser: 'outOfRange' }],
    [{ idleStop: 'own', idleMinutes: '0' }, { idleMinutes: 'outOfRange' }],
    [{ localEntry: '192.168.1.0/24' }, { localEntry: 'localNotAdded' }],
    [{ environment: [{ name: '1ST', value: '' }] }, { environment: 'variables' }],
    [{ commandLine: 'sh -c "exec' }, { commandLine: 'commandIncomplete' }],
    [{ commandLine: "run ''" }, { commandLine: 'commandEmptyArgument' }],
    [{ commandLine: 'x '.repeat(65) }, { commandLine: 'commandTooLong' }]
  ] satisfies [Partial<TemplateDraft>, unknown][])('%o', (patch, expected) => {
    expect(problems(patch)).toEqual(expected)
  })

  it('ignores the idle time while it is not used', () => {
    expect(problems({ idleStop: 'never', idleMinutes: '' })).toEqual({})
  })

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

  it('has app arguments only for an app that takes them', () => {
    expect(settings({ appArguments: ' --incognito ' }).appArguments).toBe('--incognito')
    expect(settings({ image: desktop, appArguments: '--incognito' }).appArguments).toBe('')
  })

  it('has groups only when groups have access', () => {
    expect(requestOf(draft({ groupIds: ['a'] }), catalog).groupIds).toEqual([])
    expect(requestOf(draft({ audience: 'groups', groupIds: ['a'] }), catalog).groupIds).toEqual(['a'])
  })

  it.each([
    ['deployment', null],
    ['own', 45],
    ['never', 0]
  ] as const)('writes an idle stop of %s as %s', (idleStop, minutes) => {
    expect(settings({ idleStop, idleMinutes: '45' }).idleMinutes).toBe(minutes)
  })

  it('leaves out empty rows and splits the command', () => {
    expect(
      settings({
        environment: [
          { name: ' LANG ', value: ' kept ' },
          { name: '', value: '' }
        ],
        commandLine: 'sh -c "sleep 5"'
      })
    ).toMatchObject({ environment: [{ name: 'LANG', value: ' kept ' }], command: ['sh', '-c', 'sleep 5'] })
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

  it('drops groups that were deleted', () => {
    const [school] = previewGroups.filter(({ id }) => id === 'group-school')
    expect(draftOf(previewTemplates[1], catalog, [school]).groupIds).toEqual(['group-school'])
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
