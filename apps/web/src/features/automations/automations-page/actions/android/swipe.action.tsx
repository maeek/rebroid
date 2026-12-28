import { createFieldsAction } from '../shared/fields-action'

const pixels = { kind: 'number', suffix: 'px' } as const

export const swipeAction = createFieldsAction({
  uses: 'android.swipe',
  iconKey: 'swipe',
  intro: 'fields.fromTopLeft',
  fields: [
    {
      kind: 'columns',
      fields: [
        { ...pixels, name: 'x1', label: 'pixels.startX', default: 100 },
        { ...pixels, name: 'y1', label: 'pixels.startY', default: 800 },
        { ...pixels, name: 'x2', label: 'pixels.endX', default: 100 },
        { ...pixels, name: 'y2', label: 'pixels.endY', default: 200 }
      ]
    },
    {
      kind: 'number',
      name: 'durationMs',
      label: 'fields.duration',
      default: 300,
      suffix: 'ms'
    }
  ],
  summary: ({ x1, y1, x2, y2 }, t) => t('pixels.swipe', { x1, y1, x2, y2 })
})
