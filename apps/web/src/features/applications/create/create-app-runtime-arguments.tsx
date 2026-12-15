/* eslint-disable jsx-a11y/no-noninteractive-tabindex -- Keyboard users need to focus the scrollable arguments. */

import { useEffect, useRef, useState } from 'react'
import { applyRedroidDisplayContainerArgs } from '@rebroid/core/android/redroid-runtime'
import { useTranslations } from 'next-intl'
import { CopyButton } from '@/components/ui/copy-button'
import { Disclosure, DisclosureSummary, DisclosureChevron } from '@/components/ui/disclosure'
import { EditorFormContext } from '@/components/ui/editor-form-context'
import { FormField } from '@/components/ui/form-field'
import { Textarea } from '@/components/ui/textarea'
import { verticalSettingClassName } from '@/features/applications/components/app-form-utils'
import { getCustomDisplayConfig } from '@/features/applications/components/device-form/display-values'
import { formatRuntimeArguments } from '@/features/applications/domain/format-runtime-arguments'
import type { CreateAppFormValues } from './create-app-form.types'

type CreateAppRuntimeArgumentsProps = {
  values: CreateAppFormValues
  onChange: (patch: Partial<CreateAppFormValues>) => void
  isRedroidRuntime: boolean
  argumentsError?: string
}

/** Example values, written as the runtime expects them in every language. */
const placeholders = { redroid: 'androidboot.redroid_fps=30', container: 'sleep infinity' }

/** The command Android starts with, read-only, in the same quiet style as other computed values. */
const EffectiveArguments = ({ output }: { output: string }) => {
  const t = useTranslations('applications.create.runtimeArguments')
  return (
    <div className='grid min-w-0 gap-1.5'>
      <div className='flex min-w-0 items-center justify-between gap-3'>
        <h3 className='text-sm leading-5 font-medium touch:text-base/6'>{t('effective')}</h3>
        <CopyButton
          iconOnly
          aria-label={t('copyEffective')}
          value={output}
          className='size-7 text-foreground-muted [&_svg]:size-3.5'
        />
      </div>
      <p className='text-xs leading-relaxed text-foreground-muted touch:text-sm/5'>{t('effectiveHint')}</p>
      <pre
        tabIndex={0}
        role='region'
        aria-label={t('effective')}
        className='m-0 max-h-64 min-w-0 overflow-auto rounded-control bg-surface-band/45 px-3 py-2 font-mono text-xs leading-6 whitespace-pre-wrap tabular-nums [overflow-wrap:anywhere] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none touch:text-sm/6'
      >
        <code>{output}</code>
      </pre>
    </div>
  )
}

/** Collapsed advanced row for runtime arguments, with the effective ReDroid command below the overrides. */
export const CreateAppRuntimeArguments = ({
  values,
  onChange,
  isRedroidRuntime,
  argumentsError
}: CreateAppRuntimeArgumentsProps) => {
  const t = useTranslations('applications.create.runtimeArguments')
  const argumentsSection = useRef<HTMLDetailsElement>(null)
  // Arguments the form starts with, such as those from an imported file, are worth seeing before Create.
  const [startsWithArguments] = useState(() =>
    Boolean(values.redroidExtraArgs.trim() || values.customContainerArgs.trim())
  )
  useEffect(() => {
    if ((argumentsError || startsWithArguments) && argumentsSection.current) argumentsSection.current.open = true
  }, [argumentsError, startsWithArguments])

  const customDisplayConfig =
    values.redroidDisplayProfileId === 'custom' ? (getCustomDisplayConfig(values) ?? undefined) : undefined
  const redroidArgs =
    applyRedroidDisplayContainerArgs(
      values.containerImage,
      values.redroidDisplayProfileId,
      values.redroidExtraArgs,
      customDisplayConfig,
      'redroid'
    ) ?? ''

  return (
    <Disclosure
      ref={argumentsSection}
      className='group'
    >
      <DisclosureSummary className='touch-control flex min-h-9 cursor-pointer list-none items-center gap-2 text-sm font-medium text-foreground-muted hover:text-foreground'>
        <DisclosureChevron
          direction='right'
          className='size-4'
        />
        {t('title')}
      </DisclosureSummary>
      <EditorFormContext.Provider value={false}>
        <div className='grid min-w-0 gap-4 pt-4'>
          <FormField
            label={isRedroidRuntime ? t('redroidLabel') : t('containerLabel')}
            error={argumentsError}
            description={isRedroidRuntime ? t('redroidHint') : t('containerHint')}
            layout='vertical'
            className={verticalSettingClassName}
          >
            <Textarea
              className='font-mono'
              rows={4}
              spellCheck={false}
              autoCapitalize='none'
              value={isRedroidRuntime ? values.redroidExtraArgs : values.customContainerArgs}
              placeholder={isRedroidRuntime ? placeholders.redroid : placeholders.container}
              onChange={event => {
                if (isRedroidRuntime) {
                  onChange({ redroidExtraArgs: event.target.value })
                } else {
                  onChange({ customContainerArgs: event.target.value })
                }
              }}
            />
          </FormField>
          {isRedroidRuntime ? <EffectiveArguments output={formatRuntimeArguments(redroidArgs)} /> : null}
        </div>
      </EditorFormContext.Provider>
    </Disclosure>
  )
}
