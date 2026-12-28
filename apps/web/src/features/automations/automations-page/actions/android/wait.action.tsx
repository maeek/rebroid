import { createFieldsAction } from '../shared/fields-action'

export const waitAction = createFieldsAction({
  uses: 'flow.wait',
  iconKey: 'clock',
  fields: [
    {
      kind: 'duration',
      name: 'durationMs',
      label: 'fields.duration',
      default: 1000,
      min: 1,
      max: 120_000,
      presets: [0.5, 1, 2, 5]
    }
  ],
  summary: ({ durationMs }, t) => t('wait.summary', { seconds: durationMs / 1000 })
})
