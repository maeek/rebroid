import { createFieldsAction } from '../shared/fields-action'
import { commandTimeout } from './command-timeout'

export const launchPackageAction = createFieldsAction({
  uses: 'android.launchPackage',
  iconKey: 'device',
  fields: [
    { kind: 'text', name: 'packageName', label: 'launchPackage.packageId', placeholder: 'com.example.app…' },
    {
      kind: 'boolean',
      name: 'requireSuccess',
      label: 'launchPackage.ifFails',
      no: 'launchPackage.continue',
      yes: 'launchPackage.fail'
    },
    { kind: 'advanced', label: 'launchPackage.advanced', fields: [commandTimeout] }
  ],
  summary: ({ packageName }, t) => packageName || t('launchPackage.summaryEmpty')
})
