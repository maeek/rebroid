import { createFieldsAction } from '../shared/fields-action'
import type { ViewerCommand } from '@rebroid/core/android/viewer-control'

const controls = {
  back: 'viewerCommand.back',
  home: 'viewerCommand.home',
  recents: 'viewerCommand.recents',
  wake: 'viewerCommand.wake',
  sleep: 'viewerCommand.sleep',
  power: 'viewerCommand.power',
  rotate: 'viewerCommand.rotate',
  'volume-up': 'viewerCommand.volumeUp',
  'volume-down': 'viewerCommand.volumeDown',
  mute: 'viewerCommand.mute',
  'expand-settings': 'viewerCommand.expandSettings',
  'collapse-panels': 'viewerCommand.collapsePanels'
} as const satisfies Record<ViewerCommand, string>

const isControl = (value: string): value is ViewerCommand => Object.hasOwn(controls, value)

export const viewerCommandAction = createFieldsAction({
  uses: 'android.viewerCommand',
  iconKey: 'device',
  fields: [{ kind: 'select', name: 'command', label: 'viewerCommand.label', default: 'wake', options: controls }],
  summary: ({ command }, t) => t(isControl(command) ? controls[command] : 'viewerCommand.summaryEmpty')
})
