import { createNoInputAction } from '../shared/definition-builders'
import { createFieldsAction } from '../shared/fields-action'
import type { ActionField } from '../shared/fields-action'

const textFields = [
  { kind: 'text', name: 'text', label: 'screenText.text', description: 'screenText.textDescription' },
  {
    kind: 'select',
    name: 'match',
    label: 'screenText.match',
    default: 'contains',
    options: { contains: 'screenText.contains', exact: 'screenText.exact' }
  }
] as const satisfies readonly ActionField[]

const waitFields = [
  ...textFields,
  {
    kind: 'duration',
    name: 'timeoutMs',
    label: 'uiText.waitUpTo',
    default: 30_000,
    min: 1_000,
    max: 600_000,
    presets: [10, 30, 60, 300]
  },
  {
    kind: 'advanced',
    label: 'uiText.interval',
    fields: [
      {
        kind: 'duration',
        name: 'intervalMs',
        label: 'uiText.checkEvery',
        default: 1_000,
        min: 500,
        max: 60_000,
        changed: 'uiText.intervalSummary'
      }
    ]
  }
] as const satisfies readonly ActionField[]

export const findScreenTextAction = createFieldsAction({
  uses: 'screen.findText',
  iconKey: 'search',
  fields: textFields,
  summary: ({ text }, t) => (text ? t('screenText.summary', { text }) : t('screenText.summaryEmpty'))
})

export const readScreenTextAction = createNoInputAction({ uses: 'screen.readText', iconKey: 'search' })

export const waitForScreenTextAction = createFieldsAction({
  uses: 'screen.waitForText',
  iconKey: 'clock',
  fields: waitFields,
  summary: ({ text, timeoutMs }, t) =>
    text ? t('uiText.waitSummary', { text, seconds: timeoutMs / 1000 }) : t('screenText.summaryEmpty')
})

export const tapScreenTextAction = createFieldsAction({
  uses: 'screen.tapText',
  iconKey: 'click',
  fields: waitFields,
  summary: ({ text, timeoutMs }, t) =>
    text ? t('uiText.waitSummary', { text, seconds: timeoutMs / 1000 }) : t('screenText.summaryEmpty')
})
