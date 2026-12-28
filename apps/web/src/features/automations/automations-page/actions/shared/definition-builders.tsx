import { useTranslations } from 'next-intl'
import { asDynamicTranslator } from '@/i18n/dynamic-translator'
import { useStepCatalogLabel } from '../../steps/shared/workflow-machine-type'
import { NoInputState } from './action-fields'
import { createFieldsAction } from './fields-action'
import type {
  AutomationActionDefinition,
  AutomationActionEditorProps,
  AutomationActionMessageKey
} from '../automation-action-definition'

type BaseActionOptions = Pick<AutomationActionDefinition, 'uses' | 'iconKey'>

export const createNoInputAction = ({
  noInputMessage,
  ...options
}: BaseActionOptions & { noInputMessage?: AutomationActionMessageKey }): AutomationActionDefinition => {
  function NoInputEditor({ command }: Pick<AutomationActionEditorProps, 'command'>) {
    const t = useTranslations('automationActions')
    const catalogLabel = useStepCatalogLabel()
    if (noInputMessage) return <NoInputState message={asDynamicTranslator(t)(noInputMessage)} />
    return <NoInputState message={command && catalogLabel('actionDescription', command.uses, command.description)} />
  }
  return {
    ...options,
    defaultInput: () => ({}),
    summary: (_input, t) => (noInputMessage ? asDynamicTranslator(t)(noInputMessage) : ''),
    Editor: NoInputEditor
  }
}

/** A step with a single text. `placeholder` holds example values (paths, IDs), not prose, so it is not translated. */
export const createTextAction = ({
  field,
  fieldLabel,
  fieldDescription,
  placeholder,
  multiline = false,
  maskSummary = false,
  ...options
}: BaseActionOptions & {
  field: string
  fieldLabel: AutomationActionMessageKey
  fieldDescription?: AutomationActionMessageKey
  placeholder?: string
  multiline?: boolean
  maskSummary?: boolean
}): AutomationActionDefinition =>
  createFieldsAction({
    ...options,
    fields: [
      {
        kind: 'text',
        name: field,
        label: fieldLabel,
        description: fieldDescription,
        placeholder,
        multiline,
        absolutePath: field === 'path'
      }
    ],
    summary: (values, t) => {
      const value = values[field] ?? ''
      if (maskSummary) return t('fields.characters', { count: value.length })
      return value || (fieldDescription ? asDynamicTranslator(t)(fieldDescription) : '')
    }
  })
