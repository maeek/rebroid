import { createNoInputAction } from '../shared/definition-builders'
import { createFieldsAction } from '../shared/fields-action'
import { commandTimeout } from './command-timeout'

export const expandQuickSettingsAction = createNoInputAction({
  uses: 'android.expandQuickSettings',
  iconKey: 'device',
  noInputMessage: 'systemPanels.expandQuickSettings'
})
export const collapsePanelsAction = createNoInputAction({
  uses: 'android.collapsePanels',
  iconKey: 'device',
  noInputMessage: 'systemPanels.collapsePanels'
})

export const openSystemSettingsAction = createFieldsAction({
  uses: 'android.openSystemSettings',
  iconKey: 'device',
  fields: [
    {
      kind: 'advanced',
      label: 'openSettings.advanced',
      fields: [
        {
          kind: 'select',
          name: 'screen',
          label: 'openSettings.screen',
          default: 'main',
          options: { main: 'openSettings.mainScreen' }
        },
        commandTimeout
      ]
    }
  ],
  summary: (_values, t) => t('openSettings.mainScreen')
})

export const getSettingAction = createFieldsAction({
  uses: 'android.getSetting',
  iconKey: 'device',
  fields: [
    {
      kind: 'select',
      name: 'namespace',
      label: 'getSetting.namespace',
      default: 'system',
      options: { system: 'getSetting.system', secure: 'getSetting.secure', global: 'getSetting.global' }
    },
    { kind: 'text', name: 'key', label: 'getSetting.key', placeholder: 'screen_brightness…' },
    { kind: 'advanced', label: 'getSetting.advanced', fields: [commandTimeout] }
  ],
  summary: ({ key }, t) => key || t('getSetting.summaryEmpty')
})
