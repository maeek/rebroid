import { commandTimeout } from './command-timeout'
import type { ActionField } from '../shared/fields-action'

/** Which text on the screen a step waits for, and for how long. */
export const uiTextFields = [
  { kind: 'text', name: 'text', label: 'uiText.text' },
  {
    kind: 'select',
    name: 'match',
    label: 'uiText.match',
    default: 'exact',
    options: { exact: 'uiText.exact', contains: 'uiText.contains' }
  },
  { ...commandTimeout, label: 'uiText.waitUpTo', presets: [5, 10, 15, 30] },
  {
    kind: 'advanced',
    label: 'uiText.interval',
    fields: [
      {
        kind: 'duration',
        name: 'intervalMs',
        label: 'uiText.checkEvery',
        default: 1000,
        min: 250,
        max: 10_000,
        changed: 'uiText.intervalSummary'
      }
    ]
  }
] as const satisfies readonly ActionField[]
