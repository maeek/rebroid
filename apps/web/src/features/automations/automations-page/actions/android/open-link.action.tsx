import { createFieldsAction } from '../shared/fields-action'
import { commandTimeout } from './command-timeout'

export const openLinkAction = createFieldsAction({
  uses: 'android.openLink',
  iconKey: 'route',
  fields: [
    {
      kind: 'text',
      name: 'url',
      label: 'openLink.url',
      description: 'openLink.urlDescription',
      placeholder: 'https://example.com…'
    },
    {
      kind: 'text',
      name: 'packageName',
      label: 'openLink.packageId',
      description: 'openLink.packageDescription',
      placeholder: 'com.example.app…'
    },
    { kind: 'advanced', label: 'openLink.advanced', fields: [commandTimeout] }
  ],
  summary: ({ url }, t) => url || t('openLink.summaryEmpty')
})
