'use client'

import * as React from 'react'
import { IconRestore } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { MutationSwitch } from '@/components/ui/mutation-switch'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { EditorFormContext } from './editor-form-context'
import { useFieldModified, type FieldPath } from './field-changes'
import { FieldValidation } from './field-validation'
import { FormLoadingContext } from './form-loading-boundary'
import { ModifiedIndicator } from './modified-indicator'
import { RowActionButton } from './row-actions'

interface FormFieldProps {
  children: React.ReactNode
  controlOwnsLoading?: boolean
  className?: string
  contentClassName?: string
  controlId?: string
  description?: React.ReactNode
  error?: React.ReactNode
  hint?: React.ReactNode
  hintPending?: boolean
  label: React.ReactNode
  labelAction?: React.ReactNode
  layout: 'vertical' | 'horizontal'
  /** Shows an unsaved-change marker without changing label alignment. */
  modified?: boolean
  /** Field in the nearest saved-draft comparison, including nested paths. */
  field?: FieldPath
  required?: boolean
  resetAction?: { label: string; onReset: () => void }
  surface?: 'plain' | 'band'
}

type FieldControlProps = {
  id?: string
  'aria-describedby'?: string
  'aria-invalid'?: React.AriaAttributes['aria-invalid']
}

const toggleControls = new Set<unknown>([Switch, MutationSwitch, Checkbox])

/** Marks a required field next to its label; the input itself carries `required` for assistive technology. */
const requiredMarker = '*'

export const FormField = (props: FormFieldProps) => {
  const t = useTranslations('ui')
  const {
    children,
    className,
    contentClassName,
    controlId,
    controlOwnsLoading,
    description,
    error,
    hint,
    hintPending,
    label,
    labelAction,
    layout,
    required,
    resetAction,
    surface = 'plain',
    modified: explicitModified,
    field
  } = props
  const loading = React.useContext(FormLoadingContext)
  const fieldModified = useFieldModified(field)
  const modified = explicitModified ?? fieldModified
  const inEditor = React.useContext(EditorFormContext)
  const generatedId = React.useId()
  const child = React.isValidElement<FieldControlProps>(children) ? children : null
  // An editor stacks its fields, but a switch stays on one line with its label everywhere.
  const toggle = child !== null && toggleControls.has(child.type)
  const fieldLayout = inEditor && !toggle ? 'vertical' : layout
  const id = controlId ?? child?.props.id ?? generatedId
  const resetDocument = React.useRef<Document | null>(null)
  const showReset = !loading && Boolean(resetAction)
  React.useLayoutEffect(() => {
    if (showReset || !resetDocument.current) return
    const ownerDocument = resetDocument.current
    resetDocument.current = null
    if (!loading) ownerDocument.getElementById(id)?.focus()
  }, [id, loading, showReset])
  const descriptionId = description ? `${id}-description` : undefined
  const visibleError = loading ? undefined : error
  const modifiedId = modified && !loading ? `${id}-modified` : undefined
  const errorId = visibleError ? `${id}-error` : undefined
  const showHintSkeleton = Boolean(hint) && (loading || hintPending)
  const hintId = hint && !showHintSkeleton ? `${id}-hint` : undefined
  const describedBy =
    [child?.props['aria-describedby'], descriptionId, errorId, hintId, modifiedId].filter(Boolean).join(' ') ||
    undefined
  const control = child
    ? React.cloneElement(child, {
        id,
        'aria-describedby': describedBy,
        'aria-invalid': visibleError ? true : child.props['aria-invalid']
      })
    : children

  return (
    <div
      data-slot='form-field'
      data-modified={(modified && !loading) || undefined}
      data-editor-field={inEditor || undefined}
      className={cn(
        'flex w-full min-w-0',
        fieldLayout === 'vertical'
          ? 'flex-col items-start justify-between gap-3'
          : 'flex-row items-center justify-between gap-4',
        surface === 'band' &&
          !inEditor &&
          'rounded-control border border-surface-border/60 bg-surface-band/30 px-4 py-3',
        className
      )}
    >
      <div className={cn('grid min-w-0 gap-1', fieldLayout === 'horizontal' ? 'flex-1' : 'w-full')}>
        <div className={cn('flex min-w-0 items-center gap-1', labelAction && 'flex-wrap gap-x-2')}>
          <Label
            htmlFor={id}
            className='relative min-w-0 only:flex-1 leading-5 touch:text-base/6'
          >
            {modified !== undefined ? <ModifiedIndicator modified={Boolean(modified && !loading)} /> : null}
            {label}
            {required ? <span className='ml-1 text-xs font-medium text-foreground-muted'>{requiredMarker}</span> : null}
          </Label>
          {labelAction && !loading ? <div className='ml-auto flex'>{labelAction}</div> : null}
          {showReset && resetAction ? (
            <RowActionButton
              label={resetAction.label}
              className='-my-1.5 text-foreground-muted touch:-my-2.5'
              onClick={event => {
                resetDocument.current = event.currentTarget.ownerDocument
                resetAction.onReset()
              }}
            >
              <IconRestore aria-hidden />
            </RowActionButton>
          ) : null}
        </div>
        {modifiedId ? (
          <span
            id={modifiedId}
            className='sr-only'
          >
            {t('field.unsaved')}
          </span>
        ) : null}
        {description ? (
          <p
            id={descriptionId}
            className='text-xs leading-relaxed text-foreground-muted touch:text-sm/5'
          >
            {description}
          </p>
        ) : null}
        {visibleError && fieldLayout === 'horizontal' ? (
          <FieldValidation
            id={`${id}-error`}
            error={visibleError}
          />
        ) : null}
      </div>
      <div
        className={cn(
          'min-w-0 text-sm font-normal',
          fieldLayout === 'vertical' ? 'flex w-full flex-col items-start' : 'flex shrink-0 items-center justify-end',
          fieldLayout === 'horizontal' && hint && 'flex-col items-end',
          contentClassName
        )}
      >
        {loading && !controlOwnsLoading ? (
          <div className='relative w-full min-w-0'>
            <div
              className={cn(
                'invisible flex min-w-0',
                fieldLayout === 'vertical' ? 'flex-col items-start' : 'items-center justify-end'
              )}
              aria-hidden='true'
              inert
            >
              {control}
            </div>
            <Skeleton className='absolute inset-0' />
          </div>
        ) : (
          control
        )}
        {visibleError && fieldLayout === 'vertical' ? (
          <FieldValidation
            id={`${id}-error`}
            error={visibleError}
          />
        ) : null}
        {hint ? (
          <div
            id={hintId}
            className='mt-2 text-xs leading-4 text-foreground-muted touch:text-sm/5'
          >
            {showHintSkeleton ? <HintSkeleton hint={loading ? hint : undefined} /> : hint}
          </div>
        ) : null}
      </div>
    </div>
  )
}

/** Copy that is known already keeps its room, so that a hint of two lines does not move the page when it appears. */
const HintSkeleton = ({ hint }: { hint: React.ReactNode }) =>
  typeof hint === 'string' ? (
    <span className='relative block'>
      <span
        className='invisible'
        aria-hidden
      >
        {hint}
      </span>
      <Skeleton className='absolute inset-y-0.5 start-0 w-24' />
    </span>
  ) : (
    <Skeleton className='my-0.5 h-3 w-24 touch:my-1' />
  )
