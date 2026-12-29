'use client'

import type { ReactNode } from 'react'
import { IconArrowRight, IconMinus, IconPencil, IconPlus } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { MaskedValue } from '@/shared/ui/masked-value/masked-value'

export type ChangeStatus = 'add' | 'remove' | 'update'

export type ChangeListField = {
  id: string
  label: string
  /** Absent on an added item, or when the value was not set. */
  before?: string | null
  after?: string | null
  /** Covers both values until someone asks for them, each with a button of its own. */
  secret?: boolean
}

export type ChangeListItem = {
  id: string
  title: string
  /** What tells the item apart from others of its kind: a disk's target, an interface's address. */
  subtitle?: string
  status: ChangeStatus
  /** Text beside the status, such as when the change applies. */
  tag?: ReactNode
  fields: ChangeListField[]
  /** Shown when the item has no field to list. */
  emptyNote?: string
  onSelect?: () => void
}

export type ChangeListLabels = {
  status: Record<ChangeStatus, string>
  before: string
  after: string
  empty: string
}

/** The words around a list of changes. */
export const useChangeListLabels = (): ChangeListLabels => {
  const t = useTranslations('sharedUi.changeList')
  return {
    status: { add: t('status.add'), remove: t('status.remove'), update: t('status.update') },
    before: t('before'),
    after: t('after'),
    empty: t('emptyValue')
  }
}

const statusIcons = { add: IconPlus, remove: IconMinus, update: IconPencil }

const statusTones: Record<ChangeStatus, string> = {
  add: 'bg-success/14 text-success',
  remove: 'bg-danger/14 text-danger',
  update: 'bg-warning/14 text-warning'
}

const Value = ({
  value,
  secretOf,
  side,
  status,
  labels
}: {
  value: string | null | undefined
  /** What a covered value belongs to. */
  secretOf?: string
  side: 'before' | 'after'
  status: ChangeStatus
  labels: ChangeListLabels
}) => {
  const empty = value === undefined || value === null || value === ''
  const text = empty ? labels.empty : value
  const className = cn(
    'min-w-0 rounded-[0.4rem] px-1.5 py-0.5 font-mono text-xs leading-5 [overflow-wrap:anywhere] no-underline',
    empty && 'font-sans italic text-foreground-muted',
    !empty && side === 'before' && 'text-foreground-muted line-through decoration-danger/70',
    !empty && side === 'before' && status === 'remove' && 'bg-danger/8',
    !empty && side === 'after' && 'bg-success/10 text-foreground'
  )
  const sideLabel = side === 'before' ? labels.before : labels.after
  const covered = secretOf !== undefined && !empty
  // The name of an element replaces what is in it, and a covered value has a button in it.
  const label = covered ? undefined : `${sideLabel}: ${text}`
  const content = covered ? (
    <>
      <span className='sr-only'>{`${sideLabel}: `}</span>
      <MaskedValue
        label={`${secretOf} (${sideLabel})`}
        value={text}
      />
    </>
  ) : (
    text
  )
  return side === 'before' ? (
    <del
      className={className}
      aria-label={label}
    >
      {content}
    </del>
  ) : (
    <ins
      className={className}
      aria-label={label}
    >
      {content}
    </ins>
  )
}

const FieldRow = ({
  field,
  status,
  labels
}: {
  field: ChangeListField
  status: ChangeStatus
  labels: ChangeListLabels
}) => (
  <div className='grid min-w-0 gap-x-4 gap-y-1 px-4 py-2 text-sm @min-[34rem]:grid-cols-[minmax(7rem,13rem)_minmax(0,1fr)] @min-[34rem]:items-baseline'>
    <dt className='min-w-0 text-xs text-foreground-muted [overflow-wrap:anywhere]'>{field.label}</dt>
    <dd className='flex min-w-0 flex-wrap items-center gap-1.5'>
      {status !== 'add' ? (
        <Value
          value={field.before}
          secretOf={field.secret ? field.label : undefined}
          side='before'
          status={status}
          labels={labels}
        />
      ) : null}
      {status === 'update' ? (
        <IconArrowRight
          aria-hidden='true'
          className='size-3.5 shrink-0 text-foreground-muted'
        />
      ) : null}
      {status !== 'remove' ? (
        <Value
          value={field.after}
          secretOf={field.secret ? field.label : undefined}
          side='after'
          status={status}
          labels={labels}
        />
      ) : null}
    </dd>
  </div>
)

/** One changed device or setting: what it is, how it changed and each value before and after. */
const ChangeCard = ({ item, labels }: { item: ChangeListItem; labels: ChangeListLabels }) => {
  const Icon = statusIcons[item.status]
  const title = item.onSelect ? (
    <button
      type='button'
      onClick={item.onSelect}
      className='min-w-0 cursor-pointer truncate text-start font-medium hover:underline focus-visible:outline-2 focus-visible:outline-ring'
    >
      {item.title}
    </button>
  ) : (
    <h3 className='min-w-0 truncate font-medium'>{item.title}</h3>
  )
  return (
    <section
      aria-label={item.title}
      className={cn(
        '@container min-w-0 overflow-hidden rounded-panel border border-surface-border bg-surface-editor',
        item.status === 'remove' && 'border-danger/25'
      )}
    >
      <div className='flex min-w-0 items-center gap-3 px-4 py-2.5'>
        <span
          aria-hidden='true'
          className={cn('grid size-6 shrink-0 place-items-center rounded-full', statusTones[item.status])}
        >
          <Icon
            className='size-3.5'
            stroke={2.5}
          />
        </span>
        <div className='flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 text-sm'>
          {title}
          {item.subtitle && item.subtitle.toLowerCase() !== item.title.toLowerCase() ? (
            <span className='min-w-0 truncate font-mono text-xs text-foreground-muted'>{item.subtitle}</span>
          ) : null}
        </div>
        {item.tag ? <span className='shrink-0 text-xs text-foreground-muted'>{item.tag}</span> : null}
        <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-xs font-medium', statusTones[item.status])}>
          {labels.status[item.status]}
        </span>
      </div>
      {item.fields.length ? (
        <dl className='divide-y divide-surface-border/60 border-t border-surface-border/70 py-0.5'>
          {item.fields.map(field => (
            <FieldRow
              key={field.id}
              field={field}
              status={item.status}
              labels={labels}
            />
          ))}
        </dl>
      ) : null}
      {!item.fields.length && item.emptyNote ? (
        <p className='border-t border-surface-border/70 px-4 py-2.5 text-xs text-foreground-muted'>{item.emptyNote}</p>
      ) : null}
    </section>
  )
}

/** How many items of each status a list has, as small counted chips. */
export const ChangeTally = ({ items, labels }: { items: readonly ChangeListItem[]; labels: ChangeListLabels }) => (
  <ul className='flex flex-wrap items-center gap-1.5 text-xs'>
    {(['update', 'add', 'remove'] as const).map(status => {
      const count = items.filter(item => item.status === status).length
      if (!count) return null
      return (
        <li
          key={status}
          className={cn('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-medium', statusTones[status])}
        >
          <span className='tabular-nums'>{count}</span>
          {labels.status[status]}
        </li>
      )
    })}
  </ul>
)

/** Changes as one list of cards, optionally under a heading per group. */
export const ChangeList = ({
  items,
  labels,
  heading
}: {
  items: readonly ChangeListItem[]
  labels: ChangeListLabels
  heading?: ReactNode
}) => {
  if (!items.length) return null
  return (
    <div className='grid min-w-0 gap-2'>
      {heading ? <h3 className='px-1 text-xs font-medium text-foreground-muted'>{heading}</h3> : null}
      {items.map(item => (
        <ChangeCard
          key={item.id}
          item={item}
          labels={labels}
        />
      ))}
    </div>
  )
}
