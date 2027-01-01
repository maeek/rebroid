import { createFieldsAction } from '../shared/fields-action'
import { commandTimeout } from './command-timeout'

export const readAndroidLogAction = createFieldsAction({
  uses: 'android.readLog',
  iconKey: 'text',
  fields: [
    {
      kind: 'text',
      name: 'packageName',
      label: 'readLog.packageId',
      description: 'readLog.packageDescription',
      placeholder: 'com.example.app…'
    },
    {
      kind: 'columns',
      fields: [
        {
          kind: 'select',
          name: 'level',
          label: 'readLog.level',
          default: 'info',
          options: {
            verbose: 'readLog.verbose',
            debug: 'readLog.debug',
            info: 'readLog.info',
            warning: 'readLog.warning',
            error: 'readLog.error',
            fatal: 'readLog.fatal'
          }
        },
        { kind: 'number', name: 'lines', label: 'readLog.lines', default: 200 }
      ]
    },
    {
      kind: 'advanced',
      label: 'readLog.advanced',
      fields: [{ kind: 'number', name: 'sinceMinutes', label: 'readLog.sinceMinutes', default: 0 }, commandTimeout]
    }
  ],
  summary: ({ packageName, lines }, t) =>
    packageName ? t('readLog.summaryApp', { packageName, lines }) : t('readLog.summaryAll', { lines })
})
