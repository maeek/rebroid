'use client'

import { useId, useState, type ReactNode } from 'react'
import { isSameRef } from '@rebroid/core/automation/management/ref'
import { IconChevronDown, IconLink, IconVariable } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogTitle,
  ResponsiveDialogTrigger
} from '@/components/ui/responsive-dialog'
import { controlHoverClassName, controlSurfaceClassName, focusRingClassName } from '@/components/ui/surface'
import { usePhoneViewport } from '@/hooks/use-phone-viewport'
import { cn } from '@/lib/utils'
import { managedKindIcons } from './managed-kind-icons'
import { ResourceOptions } from './resource-options'
import { isBinding, lookUp, refName, useWorkflowResources } from './use-workflow-resources'
import type { BindingValue, WorkflowResourcesQuery } from '@/shared/contracts/workflow-resources'
import type { ManagedKind, ManagedRef } from '@rebroid/core/automation/management/action'

/** What the workflow itself can put into the field: its machine, an input, or the result of an earlier step. */
export type ResourceOption = { value: ManagedRef | BindingValue; label: string; detail?: string }

export type ResourcePickerProps = {
  kind: ManagedKind
  value: ManagedRef | BindingValue | undefined
  onChange: (next: ManagedRef | BindingValue) => void
  fromWorkflow: readonly ResourceOption[]
  /** Makes an input of it, so that the person who starts the workflow chooses the object. */
  askAtRun?: () => void
  /** Why that is not possible here. */
  askAtRunRefused?: string
  /** For a field that can stay empty: what empty means. */
  none?: { label: string; onClear: () => void }
  /** The step that the object is for, and the machine that it names, where the list depends on them. */
  uses?: string
  machine?: WorkflowResourcesQuery['machine']
  /** Leaves out what stands on another host, when the step already says which one it is about. */
  hostId?: string
  /** Of the button, which `FormField` sets. */
  id?: string
  disabled?: boolean
  'aria-label'?: string
  'aria-describedby'?: string
  'aria-invalid'?: boolean
}

const isSameBinding = (left: BindingValue, right: BindingValue) => JSON.stringify(left) === JSON.stringify(right)

export const isSameValue = (kind: ManagedKind, left: ManagedRef | BindingValue, right: ManagedRef | BindingValue) => {
  if (isBinding(left)) return isBinding(right) && isSameBinding(left, right)
  return !isBinding(right) && isSameRef(kind, left, right)
}

/** The name of an object, which the list knows better than the step. */
export function StoredObject({ query, value }: { query: WorkflowResourcesQuery; value: ManagedRef }) {
  const t = useTranslations('managementSteps.resource')
  const { found } = useWorkflowResources(query)
  const entry = lookUp(query.kind, value, found)
  const Icon = managedKindIcons[query.kind]
  const isGone = entry === 'gone'
  const known = entry && !isGone ? entry : undefined
  const detail = known?.detail ?? known?.group
  return (
    <>
      <Icon
        aria-hidden
        className='size-4 shrink-0 text-foreground-muted'
      />
      <span className='min-w-0 truncate'>{known?.name ?? refName(value)}</span>
      {detail ? <span className='min-w-0 shrink-[2] truncate text-xs text-foreground-muted'>{detail}</span> : null}
      {isGone ? <span className='shrink-0 text-xs text-warning'>{t('gone')}</span> : null}
    </>
  )
}

const bindingText = (value: BindingValue) => {
  if ('$input' in value) return value.$input
  const { $ref } = value
  return $ref.source === 'stepOutput' ? `${$ref.stepId} → ${$ref.outputKey}` : $ref.key
}

/** A value that the workflow fills in, drawn as a token so that it does not read as the name of an object. */
export function BoundObject({ value, fromWorkflow }: { value: BindingValue; fromWorkflow: readonly ResourceOption[] }) {
  const option = fromWorkflow.find(item => isBinding(item.value) && isSameBinding(item.value, value))
  const Icon = '$input' in value ? IconVariable : IconLink
  return (
    <>
      <Icon
        aria-hidden
        className='size-4 shrink-0 text-primary'
      />
      <span className='min-w-0 truncate'>{option?.label ?? bindingText(value)}</span>
      {option?.detail ? (
        <span className='min-w-0 shrink-[2] truncate text-xs text-foreground-muted'>{option.detail}</span>
      ) : null}
    </>
  )
}

/** The list of `ResourceOptions` beside its button, or in a drawer on a phone. */
export function ResourceOptionsPopup({
  title,
  trigger,
  disabled,
  children
}: {
  title: string
  trigger: ReactNode
  disabled?: boolean
  children: (close: () => void) => ReactNode
}) {
  const [open, setOpen] = useState(false)
  const isPhone = usePhoneViewport()
  const close = () => setOpen(false)
  const change = (next: boolean) => setOpen(next && !disabled)
  if (isPhone)
    return (
      <ResponsiveDialog
        open={open}
        onOpenChange={change}
      >
        <ResponsiveDialogTrigger asChild>{trigger}</ResponsiveDialogTrigger>
        <ResponsiveDialogContent drawerClassName='h-[88dvh] max-h-[88dvh]'>
          <ResponsiveDialogBody>
            <ResponsiveDialogTitle>{title}</ResponsiveDialogTitle>
            {children(close)}
          </ResponsiveDialogBody>
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    )
  return (
    <Popover
      open={open}
      onOpenChange={change}
    >
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        align='start'
        collisionPadding={8}
        aria-label={title}
        className='w-[max(var(--anchor-width),22rem)] max-w-[calc(100vw-1rem)] p-1.5'
      >
        {children(close)}
      </PopoverContent>
    </Popover>
  )
}

/** Picks one object of a kind: one that the workflow has at hand, or one that exists. */
export function ResourcePicker({
  kind,
  value,
  onChange,
  fromWorkflow,
  askAtRun,
  askAtRunRefused,
  none,
  uses,
  machine,
  hostId,
  disabled,
  'aria-describedby': describedBy,
  ...attributes
}: ResourcePickerProps) {
  const t = useTranslations('managementSteps.kind')
  const valueId = useId()
  const query = { kind, uses, machine }
  const shown = () => {
    if (!value) return <span className='truncate text-foreground-muted'>{none ? none.label : t(`${kind}.choose`)}</span>
    return isBinding(value) ? (
      <BoundObject
        value={value}
        fromWorkflow={fromWorkflow}
      />
    ) : (
      <StoredObject
        query={query}
        value={value}
      />
    )
  }
  return (
    <ResourceOptionsPopup
      title={t(`${kind}.choose`)}
      disabled={disabled}
      trigger={
        <button
          {...attributes}
          type='button'
          disabled={disabled}
          aria-haspopup='dialog'
          aria-describedby={[valueId, describedBy].filter(Boolean).join(' ')}
          className={cn(
            'touch-control flex h-9 w-full min-w-0 items-center gap-2 rounded-control px-3 text-left text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-danger touch:text-base/6',
            controlSurfaceClassName,
            controlHoverClassName,
            focusRingClassName
          )}
        >
          <span
            id={valueId}
            className='flex min-w-0 flex-1 items-center gap-2'
          >
            {shown()}
          </span>
          <IconChevronDown
            aria-hidden
            className='size-4 shrink-0 text-foreground-muted'
          />
        </button>
      }
    >
      {close => (
        <ResourceOptions
          query={query}
          hostId={hostId}
          fromWorkflow={fromWorkflow}
          askAtRun={
            askAtRun &&
            (() => {
              close()
              askAtRun()
            })
          }
          askAtRunRefused={askAtRunRefused}
          none={
            none && {
              label: none.label,
              onClear: () => {
                close()
                none.onClear()
              }
            }
          }
          selected={value && (other => isSameValue(kind, value, other))}
          onChoose={next => {
            close()
            onChange(next)
          }}
        />
      )}
    </ResourceOptionsPopup>
  )
}
