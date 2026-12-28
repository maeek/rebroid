import { createFieldsAction } from '../shared/fields-action'

const pixels = { kind: 'number', default: 100, suffix: 'px' } as const

export const tapAction = createFieldsAction({
  uses: 'android.tap',
  iconKey: 'click',
  intro: 'fields.fromTopLeft',
  fields: [
    {
      kind: 'columns',
      fields: [
        { ...pixels, name: 'x', label: 'pixels.x' },
        { ...pixels, name: 'y', label: 'pixels.y' }
      ]
    }
  ],
  summary: (point, t) => t('pixels.point', point)
})
