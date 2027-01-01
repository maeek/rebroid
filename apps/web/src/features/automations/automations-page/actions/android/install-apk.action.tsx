'use client'

import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { useFailureText } from '@/hooks/use-failure-text'
import { usePickerOptions } from '@/hooks/use-picker-options'
import { getBff } from '@/lib/http/bff'
import { AutomationActionField } from '../../steps/value-ref/automation-action-field'
import { AdvancedActionFields } from '../shared/advanced-action-fields'
import { DurationField } from '../shared/duration-field'
import { numberInputValue, stringInputValue } from '../shared/input-values'
import type { AutomationActionDefinition, AutomationActionEditorProps } from '../automation-action-definition'
import type { ApkChoice } from '@/shared/contracts/apk-library'

const defaultTimeoutMs = 180_000

/** A step installs one APK of the library, or the newest that the library has of an app at each run. */
const installsNewest = (input: Record<string, unknown>) => input.newestOf !== undefined

const choices = ['one', 'newest'] as const

const readChoices = (signal: AbortSignal) => getBff<ApkChoice[]>('/api/bff/apks', signal)

function InstallApkEditor({ input, patchInput }: Pick<AutomationActionEditorProps, 'input' | 'patchInput'>) {
  const t = useTranslations('automationActions')
  const failureText = useFailureText()
  const { items, loading, error } = usePickerOptions(['saved-apks'], true, readChoices)
  const apkId = stringInputValue(input, 'apkId')
  const newest = installsNewest(input)
  const newestOf = stringInputValue(input, 'newestOf')
  const timeoutMs = numberInputValue(input, 'timeoutMs', defaultTimeoutMs)
  const options = (items ?? []).map(({ id, displayName, originalName, packageName }) => ({
    value: id,
    label: displayName ?? originalName,
    description: packageName ?? undefined
  }))
  const packages = new Set([...(newestOf ? [newestOf] : []), ...(items ?? []).flatMap(item => item.packageName ?? [])])
  const missing = !!apkId && !!items && !options.some(({ value }) => value === apkId)
  let description = t('installApk.description')
  if (error) description = failureText.message(error, t('installApk.loadFailed'))
  else if (loading && !items) description = t('installApk.loading')
  else if (items?.length === 0) description = t('installApk.empty')
  return (
    <div className='grid gap-4'>
      <FormField
        layout='vertical'
        label={t('installApk.which')}
      >
        <SegmentedControl
          aria-label={t('installApk.which')}
          value={newest ? 'newest' : 'one'}
          options={choices.map(value => ({ value, label: t(`installApk.choice.${value}`) }))}
          onValueChange={next =>
            patchInput(next === 'newest' ? { apkId: undefined, newestOf: '' } : { newestOf: undefined, apkId: '' })
          }
        />
      </FormField>
      {newest ? (
        <AutomationActionField
          key='newestOf'
          field='newestOf'
          label={t('installApk.app')}
          description={items?.length ? t('installApk.newestDescription') : description}
        >
          <SingleSelectCombobox
            options={[...packages].map(value => ({ value, label: value }))}
            value={newestOf}
            placeholder={t('installApk.chooseApp')}
            onValueChange={value => patchInput({ newestOf: value })}
          />
        </AutomationActionField>
      ) : (
        <AutomationActionField
          key='apkId'
          field='apkId'
          label={t('installApk.apk')}
          description={description}
          error={missing ? t('installApk.notFound') : undefined}
        >
          <SingleSelectCombobox
            // An APK that is no longer in the library stays in the step until another one is chosen.
            options={missing || (apkId && !items) ? [{ value: apkId, label: apkId }, ...options] : options}
            value={apkId}
            placeholder={t('installApk.choose')}
            onValueChange={value => patchInput({ apkId: value })}
          />
        </AutomationActionField>
      )}
      <AdvancedActionFields
        label={t('installApk.advanced')}
        summary={timeoutMs === defaultTimeoutMs ? undefined : t('fields.customTimeout')}
      >
        <DurationField
          input={input}
          field='timeoutMs'
          label={t('fields.timeout')}
          fallback={defaultTimeoutMs}
          min={10_000}
          max={600_000}
          presets={[60, 180, 600]}
          patchInput={patchInput}
        />
      </AdvancedActionFields>
    </div>
  )
}

export const installApkAction: AutomationActionDefinition = {
  uses: 'android.installApk',
  iconKey: 'file-import',
  defaultInput: () => ({ apkId: '', timeoutMs: defaultTimeoutMs }),
  normalizeInput: input => ({ timeoutMs: numberInputValue(input, 'timeoutMs', defaultTimeoutMs) }),
  // Only the id is in the step, and it says nothing to a person.
  summaryIsComplete: true,
  summary: (input, t) => {
    const packageName = stringInputValue(input, 'newestOf')
    if (packageName) return t('installApk.summaryNewest', { packageName })
    if (installsNewest(input)) return t('installApk.chooseApp')
    return stringInputValue(input, 'apkId') ? t('installApk.summary') : t('installApk.choose')
  },
  Editor: InstallApkEditor
}
