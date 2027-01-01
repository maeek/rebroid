'use client'

import { IconPlus, IconX } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ResourceOptions } from './resource-options'
import {
  BoundObject,
  isSameValue,
  ResourceOptionsPopup,
  StoredObject,
  type ResourceOption,
  type ResourcePickerProps
} from './resource-picker'
import { isBinding, refName } from './use-workflow-resources'
import type { BindingValue } from '@/shared/contracts/workflow-resources'
import type { ManagedRef } from '@rebroid/core/automation/management/action'

type Value = ManagedRef | BindingValue

const nameOf = (value: Value, fromWorkflow: readonly ResourceOption[]) => {
  if (!isBinding(value)) return refName(value)
  const option = fromWorkflow.find(
    item => isBinding(item.value) && JSON.stringify(item.value) === JSON.stringify(value)
  )
  return option?.label ?? ('$input' in value ? value.$input : '')
}

/** Picks several objects of a kind, or the whole list that an earlier step found. */
export function ResourceListPicker({
  kind,
  value,
  onChange,
  fromWorkflow,
  wholeLists,
  uses,
  machine,
  hostId,
  disabled,
  ...attributes
}: Omit<ResourcePickerProps, 'value' | 'onChange' | 'none' | 'askAtRun' | 'askAtRunRefused'> & {
  value: readonly Value[] | BindingValue | undefined
  onChange: (next: Value[] | BindingValue | undefined) => void
  /** Results that are lists, which fill the field as a whole. */
  wholeLists: readonly ResourceOption[]
}) {
  const t = useTranslations('managementSteps')
  const query = { kind, uses, machine }
  const whole = value && !Array.isArray(value) ? (value as BindingValue) : undefined
  const items = whole || !value ? [] : (value as readonly Value[])
  const rows = whole ? [whole] : items
  const options = [...fromWorkflow, ...(items.length === 0 ? wholeLists : [])]
  const known = [...fromWorkflow, ...wholeLists]
  const remove = (index: number) => {
    const rest = items.filter((_, position) => position !== index)
    onChange(rest.length > 0 ? rest : undefined)
  }
  return (
    <div className='grid w-full min-w-0 gap-1.5'>
      {rows.length > 0 ? (
        <ul className='grid min-w-0 gap-1'>
          {rows.map((item, index) => (
            <li
              key={index}
              className='flex min-w-0 items-center gap-2 rounded-control bg-surface-band/50 pl-3 text-sm'
            >
              {isBinding(item) ? (
                <BoundObject
                  value={item}
                  fromWorkflow={known}
                />
              ) : (
                <StoredObject
                  query={query}
                  value={item}
                />
              )}
              <Button
                type='button'
                variant='ghost'
                size='icon-sm'
                disabled={disabled}
                className='ml-auto'
                aria-label={t('resource.remove', { name: nameOf(item, known) })}
                onClick={() => (whole ? onChange(undefined) : remove(index))}
              >
                <IconX aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {whole ? null : (
        <ResourceOptionsPopup
          title={t(`kind.${kind}.choose`)}
          disabled={disabled}
          trigger={
            <Button
              {...attributes}
              type='button'
              variant='outline'
              size='sm'
              disabled={disabled}
              className='w-fit'
            >
              <IconPlus aria-hidden />
              {items.length > 0 ? t('resource.add') : t(`kind.${kind}.choose`)}
            </Button>
          }
        >
          {close => (
            <ResourceOptions
              query={query}
              hostId={hostId}
              fromWorkflow={options}
              onChoose={next => {
                close()
                const isWhole = wholeLists.some(option => isSameValue(kind, option.value, next))
                if (isWhole && isBinding(next)) onChange(next)
                else if (!items.some(item => isSameValue(kind, item, next))) onChange([...items, next])
              }}
            />
          )}
        </ResourceOptionsPopup>
      )}
    </div>
  )
}
