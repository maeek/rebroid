import { useEffect, useRef, useState } from 'react'
import { applyRedroidDisplayContainerArgs } from '@rebroid/core/android/redroid-runtime'
import { Disclosure, DisclosureSummary, DisclosureChevron } from '@/components/ui/disclosure'
import { EditorFormContext } from '@/components/ui/editor-form-context'
import { FormField } from '@/components/ui/form-field'
import { Surface } from '@/components/ui/surface'
import { Textarea } from '@/components/ui/textarea'
import { verticalSettingClassName } from '@/features/applications/components/app-form-utils'
import { getCustomDisplayConfig } from '@/features/applications/components/device-form/display-values'
import { formatRuntimeArguments } from '@/features/applications/domain/format-runtime-arguments'
import { cn } from '@/lib/utils'
import { CodeViewer } from '@/shared/ui/code-viewer'
import type { CreateAppFormValues } from './create-app-form.types'

type CreateAppRuntimeArgumentsProps = {
  values: CreateAppFormValues
  onChange: (patch: Partial<CreateAppFormValues>) => void
  isRedroidRuntime: boolean
  argumentsError?: string
}

/** Collapsed advanced row for runtime arguments, with the effective ReDroid command beside the overrides. */
export const CreateAppRuntimeArguments = ({
  values,
  onChange,
  isRedroidRuntime,
  argumentsError
}: CreateAppRuntimeArgumentsProps) => {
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
      className='group @container/runtime'
    >
      <DisclosureSummary className='touch-control flex min-h-9 cursor-pointer list-none items-center gap-2 text-sm font-medium text-foreground-muted hover:text-foreground'>
        <DisclosureChevron
          direction='right'
          className='size-4'
        />
        Runtime arguments
      </DisclosureSummary>
      <EditorFormContext.Provider value={false}>
        <div
          className={cn(
            'grid items-start gap-4 pt-4',
            isRedroidRuntime && '@min-[42rem]/runtime:grid-cols-2 @min-[42rem]/runtime:gap-x-form-column'
          )}
        >
          <div className='grid min-w-0 gap-3'>
            <FormField
              label={isRedroidRuntime ? 'Additional ReDroid arguments' : 'Container arguments'}
              error={argumentsError}
              description={
                isRedroidRuntime
                  ? 'Override matching androidboot or property values, such as FPS or proxy settings.'
                  : 'Optional Docker Cmd override for images that would otherwise exit.'
              }
              layout='vertical'
              className={verticalSettingClassName}
            >
              <Textarea
                className='font-mono'
                rows={4}
                spellCheck={false}
                autoCapitalize='none'
                value={isRedroidRuntime ? values.redroidExtraArgs : values.customContainerArgs}
                placeholder={isRedroidRuntime ? 'androidboot.redroid_fps=30' : 'sleep infinity'}
                onChange={event => {
                  if (isRedroidRuntime) {
                    onChange({ redroidExtraArgs: event.target.value })
                  } else {
                    onChange({ customContainerArgs: event.target.value })
                  }
                }}
              />
            </FormField>
            {isRedroidRuntime ? (
              <p className='text-xs leading-relaxed text-foreground-muted'>
                Managed ADB uses TCP port 5555. Configure Android GPU rendering in Administration → Android defaults.
              </p>
            ) : null}
          </div>
          {isRedroidRuntime ? (
            <Surface
              level='control'
              className='min-w-0 bg-surface-panel p-4'
            >
              <CodeViewer
                title='Effective arguments'
                headingLevel={3}
                formatLabel='Shell'
                description='Includes your overrides. Platform rendering settings apply at startup.'
                output={formatRuntimeArguments(redroidArgs)}
              />
            </Surface>
          ) : null}
        </div>
      </EditorFormContext.Provider>
    </Disclosure>
  )
}
