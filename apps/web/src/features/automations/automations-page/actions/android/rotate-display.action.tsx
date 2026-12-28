import { createFieldsAction } from '../shared/fields-action'
import type { ScreenOrientation } from '@rebroid/core/android/screen-orientation'

const orientations = {
  portrait: 'rotate.portrait',
  landscape: 'rotate.landscape',
  'reverse-portrait': 'rotate.reversePortrait',
  'reverse-landscape': 'rotate.reverseLandscape'
} as const satisfies Record<ScreenOrientation, string>

const isOrientation = (value: string): value is ScreenOrientation => Object.hasOwn(orientations, value)

export const rotateDisplayAction = createFieldsAction({
  uses: 'android.rotateDisplay',
  iconKey: 'rotate',
  fields: [{ kind: 'select', name: 'orientation', label: 'rotate.label', default: 'landscape', options: orientations }],
  summary: ({ orientation }, t) => t(isOrientation(orientation) ? orientations[orientation] : 'rotate.summaryEmpty')
})
