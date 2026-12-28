import { createFieldsAction } from '../shared/fields-action'
import { commandTimeout } from './command-timeout'

export const listPackagesAction = createFieldsAction({
  uses: 'android.listPackages',
  iconKey: 'search',
  fields: [
    { kind: 'text', name: 'query', label: 'listPackages.filter', placeholder: 'com.example…' },
    {
      kind: 'boolean',
      name: 'includeSystem',
      label: 'listPackages.set',
      no: 'listPackages.thirdParty',
      yes: 'listPackages.all'
    },
    {
      kind: 'advanced',
      label: 'listPackages.advanced',
      fields: [{ kind: 'number', name: 'maxResults', label: 'fields.maxResults', default: 50 }, commandTimeout]
    }
  ],
  summary: ({ query }, t) => (query ? t('listPackages.summaryQuery', { query }) : t('listPackages.summaryAll'))
})
