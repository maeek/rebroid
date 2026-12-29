import { createFieldsAction } from '../shared/fields-action'
import { commandTimeout } from './command-timeout'
import type { AutomationActionDefinition, AutomationActionMessageKey } from '../automation-action-definition'

const createPackageAction = ({
  intro,
  ...options
}: Pick<AutomationActionDefinition, 'uses' | 'iconKey'> & { intro?: AutomationActionMessageKey }) =>
  createFieldsAction({
    ...options,
    intro,
    fields: [
      { kind: 'text', name: 'packageName', label: 'launchPackage.packageId', placeholder: 'com.example.app…' },
      { kind: 'advanced', label: 'changePackage.advanced', fields: [commandTimeout] }
    ],
    summary: ({ packageName }, t) => packageName || t('launchPackage.summaryEmpty')
  })

export const stopPackageAction = createPackageAction({ uses: 'android.stopPackage', iconKey: 'x' })

export const clearPackageDataAction = createPackageAction({
  uses: 'android.clearPackageData',
  iconKey: 'restore',
  intro: 'changePackage.clearWarning'
})

export const uninstallPackageAction = createPackageAction({
  uses: 'android.uninstallPackage',
  iconKey: 'trash',
  intro: 'changePackage.uninstallWarning'
})
