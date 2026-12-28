import { createFieldsAction } from '../shared/fields-action'
import { commandTimeout } from './command-timeout'

export const adbShellAction = createFieldsAction({
  uses: 'android.adbShell',
  iconKey: 'terminal',
  fields: [
    {
      kind: 'text',
      name: 'command',
      label: 'adbShell.command',
      description: 'adbShell.description',
      placeholder: 'getprop ro.build.version.release…',
      multiline: true,
      code: true
    },
    { kind: 'advanced', label: 'adbShell.advanced', fields: [{ ...commandTimeout, default: 15_000 }] }
  ],
  summary: ({ command }, t) => (command ? t('adbShell.summaryCustom') : t('adbShell.summaryEmpty'))
})
