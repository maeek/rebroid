import { readFileSync } from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'
import * as en from '@/i18n/messages/en'
import * as pl from '@/i18n/messages/pl'
import * as zh from '@/i18n/messages/zh'
import { automationActionPresentation } from '@/shared/model/workflow-action-presentation'
import { getAutomationActionDefinitions } from '../../actions/action-registry'

/** The steps of the orchestrator, as its own spec writes them. Steps that manage Rebroid are checked beside their file. */
const file = path.resolve(import.meta.dirname, '../../../../../../../../packages/core/src/automation/native-steps.txt')
const steps = readFileSync(file, 'utf8')
  .trim()
  .split('\n')
  .map(line => {
    const [uses, ...describedOn] = line.split(' ')
    return { uses, describedOn }
  })
const names = steps.map(({ uses }) => uses)

/** Where the description of a step on one kind of target is. The others are shown in English. */
const descriptionsOn: Readonly<Record<string, string>> = {
  container: 'containerActionDescription',
  'container-workspace': 'containerWorkspaceActionDescription',
  'virtual-machine': 'virtualMachineActionDescription'
}

const at = (messages: unknown, key: string) =>
  key.split('.').reduce<unknown>((inside, part) => (inside as Record<string, unknown> | undefined)?.[part], messages)

// The editor shows a step that it does not know as one for a device, in English and with any icon, and fails nowhere.
it('has a group, an icon and a form for every step of the orchestrator, and none for others', () => {
  expect(Object.keys(automationActionPresentation).toSorted()).toEqual(names.toSorted())
  const defined = getAutomationActionDefinitions().map(({ uses }) => uses)
  expect(defined.toSorted()).toEqual(names.toSorted())
})

it.each(Object.entries({ en, pl, zh }))('says in %s what every step is called and what it does', (_, { catalog }) => {
  const keys = steps.flatMap(({ uses, describedOn }) => [
    `action.${uses}`,
    `actionDescription.${uses}`,
    ...describedOn.map(kind => `${descriptionsOn[kind] ?? kind}.${uses}`)
  ])
  expect(keys.filter(key => typeof at(catalog, key) !== 'string')).toEqual([])
})
