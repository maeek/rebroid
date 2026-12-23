import { useTranslations } from 'next-intl'
import { asDynamicTranslator } from '@/i18n/dynamic-translator'
import { useStepCatalogLabel } from '../../steps/shared/workflow-machine-type'
import { NoInputState, TextField } from './action-fields'
import { normalizeStringInput, stringInputValue } from './input-values'
import type {
  AutomationActionCategory,
  AutomationActionDefinition,
  AutomationActionEditorProps,
  AutomationActionIconKey,
  AutomationActionMessageKey
} from '../automation-action-definition'

interface BaseActionOptions {
  uses: string
  category: AutomationActionCategory
  iconKey: AutomationActionIconKey
  noInputMessage?: AutomationActionMessageKey
}

function NoInputEditor({
  message,
  command
}: {
  message?: AutomationActionMessageKey
  command: AutomationActionEditorProps['command']
}) {
  const t = useTranslations('automationActions')
  const catalogLabel = useStepCatalogLabel()
  let fallback: string | undefined
  if (command) fallback = catalogLabel('actionDescription', command.uses, command.description)
  return <NoInputState message={message ? asDynamicTranslator(t)(message) : fallback} />
}

export const createNoInputAction = ({ noInputMessage, ...options }: BaseActionOptions): AutomationActionDefinition => ({
  ...options,
  defaultInput: () => ({}),
  summary: (_input, t) => (noInputMessage ? asDynamicTranslator(t)(noInputMessage) : ''),
  renderEditor: ({ command }) => (
    <NoInputEditor
      message={noInputMessage}
      command={command}
    />
  )
})

interface TextActionOptions {
  field: string
  fieldLabel: AutomationActionMessageKey
  defaultValue?: string
  multiline?: boolean
  fieldDescription?: AutomationActionMessageKey
  placeholder?: string
  maskSummary?: boolean
}

function TextActionEditor({
  field,
  fieldLabel,
  multiline = false,
  fieldDescription,
  placeholder,
  input,
  patchInput
}: TextActionOptions & Pick<AutomationActionEditorProps, 'input' | 'patchInput'>) {
  const t = useTranslations('automationActions')
  const value = stringInputValue(input, field)
  return (
    <TextField
      field={field}
      label={asDynamicTranslator(t)(fieldLabel)}
      multiline={multiline}
      description={fieldDescription ? asDynamicTranslator(t)(fieldDescription) : undefined}
      placeholder={placeholder}
      error={!multiline && field === 'path' && value && !value.startsWith('/') ? t('fields.absolutePath') : undefined}
      value={value}
      onChange={next => patchInput({ [field]: next })}
    />
  )
}

/** A single text field. `placeholder` holds example values (paths, IDs), not prose, so it is not translated. */
export const createTextAction = ({
  field,
  fieldLabel,
  defaultValue = '',
  multiline = false,
  fieldDescription,
  placeholder,
  maskSummary = false,
  ...options
}: BaseActionOptions & TextActionOptions): AutomationActionDefinition => ({
  ...options,
  defaultInput: () => ({ [field]: defaultValue }),
  normalizeInput: input => normalizeStringInput(input, field, defaultValue),
  summary: (input, t) => {
    const value = stringInputValue(input, field)
    if (maskSummary) return t('fields.characters', { count: value.length })
    return value || (fieldDescription ? asDynamicTranslator(t)(fieldDescription) : '')
  },
  renderEditor: ({ input, patchInput }) => (
    <TextActionEditor
      field={field}
      fieldLabel={fieldLabel}
      multiline={multiline}
      fieldDescription={fieldDescription}
      placeholder={placeholder}
      input={input}
      patchInput={patchInput}
    />
  )
})
