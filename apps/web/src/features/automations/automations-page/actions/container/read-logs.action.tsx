import { createFieldsAction } from '../shared/fields-action'

export const readContainerLogsAction = createFieldsAction({
  uses: 'container.readLogs',
  iconKey: 'text',
  fields: [{ kind: 'number', name: 'lines', label: 'readLogs.lines', default: 100 }],
  summary: ({ lines }, t) => t('readLogs.summary', { lines })
})
