'use client'

import { useId } from 'react'
import { managedKinds } from '@rebroid/core/automation/management/action'
import { IconLink, IconMessageQuestion, IconRefresh, IconVariable } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { Skeleton } from '@/components/ui/skeleton'
import { useFormatters } from '@/lib/use-formatters'
import { managedKindIcons } from './managed-kind-icons'
import { useWorkflowResources } from './use-workflow-resources'
import type { ResourceOption } from './resource-picker'
import type { BindingValue, WorkflowResource, WorkflowResourcesQuery } from '@/shared/contracts/workflow-resources'
import type { ManagedRef } from '@rebroid/core/automation/management/action'

type Chosen = ManagedRef | BindingValue

const askChoice = 'ask'
const noneChoice = 'none'

const iconClassName = 'size-4 text-foreground-muted'
const InputMark = () => (
  <IconVariable
    aria-hidden
    className={iconClassName}
  />
)
const ResultMark = () => (
  <IconLink
    aria-hidden
    className={iconClassName}
  />
)
const AskMark = () => (
  <IconMessageQuestion
    aria-hidden
    className={iconClassName}
  />
)

const kindMarks = Object.fromEntries(
  managedKinds.map(kind => {
    const Icon = managedKindIcons[kind]
    const KindMark = () => (
      <Icon
        aria-hidden
        className={iconClassName}
      />
    )
    return [kind, KindMark]
  })
)

const unavailableMessages = {
  permission: 'noPermission',
  administrator: 'administratorsOnly',
  feature: 'featureOff'
} as const

const storedRef = ({ ref, name }: WorkflowResource): ManagedRef => ({ ...ref, label: name.slice(0, 200) })

/** What can be chosen: first what the workflow has, then the objects that exist. */
export function ResourceOptions({
  query,
  hostId,
  fromWorkflow,
  askAtRun,
  askAtRunRefused,
  none,
  selected,
  onChoose
}: {
  query: WorkflowResourcesQuery
  hostId?: string
  fromWorkflow: readonly ResourceOption[]
  askAtRun?: () => void
  askAtRunRefused?: string
  none?: { label: string; onClear: () => void }
  /** What an option holds when it is the chosen one. */
  selected?: (value: Chosen) => boolean
  onChoose: (value: Chosen) => void
}) {
  const t = useTranslations('managementSteps')
  const format = useFormatters()
  const searchId = useId()
  const { kind } = query
  const { found, failed, retry } = useWorkflowResources(query)
  const ofWorkflow = t('resource.fromWorkflow')
  const values = new Map<string, Chosen>()
  const options = fromWorkflow.map(({ value, label, detail }, index) => {
    const id = `workflow:${index}`
    values.set(id, value)
    return {
      value: id,
      label,
      description: detail,
      group: ofWorkflow,
      Artwork: '$input' in value ? InputMark : ResultMark
    }
  })
  const actions = [
    ...(askAtRun || askAtRunRefused
      ? [
          {
            value: askChoice,
            label: t('resource.askAtRun'),
            description: askAtRunRefused ?? t('resource.askAtRunHint'),
            disabled: Boolean(askAtRunRefused),
            group: ofWorkflow,
            Artwork: AskMark
          }
        ]
      : []),
    ...(none ? [{ value: noneChoice, label: none.label, group: t(`kind.${kind}.name`) }] : [])
  ]
  const items = (found?.items ?? []).filter(({ ref }) => !hostId || !('hostId' in ref) || ref.hostId === hostId)
  const objects = items.map((item, index) => {
    const id = `object:${index}`
    values.set(id, storedRef(item))
    const made = item.at ? format.dateTime(item.at) : undefined
    return {
      value: id,
      label: item.name,
      description: [item.detail, made].filter(Boolean).join(', ') || undefined,
      group: item.group ?? t(`kind.${kind}.name`),
      Artwork: kindMarks[kind]
    }
  })
  const all = [...options, ...actions, ...objects]
  const current = [...values].find(([, value]) => selected?.(value))?.[0] ?? ''

  const status = () => {
    if (failed)
      return (
        <div
          role='alert'
          className='flex items-center justify-between gap-2 py-1 pl-3 text-sm text-foreground-muted'
        >
          {t('resource.failed')}
          <Button
            type='button'
            variant='ghost'
            size='sm'
            onClick={retry}
          >
            <IconRefresh aria-hidden />
            {t('resource.retry')}
          </Button>
        </div>
      )
    if (!found)
      return (
        <div
          role='status'
          aria-label={t('resource.loading')}
          className='grid gap-2 px-3 py-2'
        >
          <Skeleton className='h-4 w-2/3' />
          <Skeleton className='h-4 w-1/2' />
          <Skeleton className='h-4 w-3/5' />
        </div>
      )
    let text: string | undefined
    if (found.unavailable) text = t(`resource.${unavailableMessages[found.unavailable]}`)
    else if (found.incomplete) text = t('resource.incomplete')
    else if (items.length === 0) text = t(`kind.${kind}.none`)
    return text ? <p className='px-3 py-2 text-sm text-foreground-muted'>{text}</p> : null
  }

  return (
    <div className='grid min-w-0 gap-1'>
      {all.length > 0 ? (
        <SingleSelectCombobox
          inline
          id={searchId}
          aria-label={t('resource.searchKind', { kind: t(`kind.${kind}.name`) })}
          placeholder={t('resource.search')}
          options={all}
          value={current}
          onValueChange={choice => {
            if (choice === askChoice) askAtRun?.()
            else if (choice === noneChoice) none?.onClear()
            else {
              const value = values.get(choice)
              if (value) onChoose(value)
            }
          }}
        />
      ) : null}
      {status()}
    </div>
  )
}
