'use client'

import { useDeferredValue, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { DisclosureChevron } from '@/components/ui/disclosure'
import { RowActions } from '@/components/ui/row-actions'
import { Section } from '@/components/ui/section'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Skeleton } from '@/components/ui/skeleton'
import { editorSectionClassName, focusRingClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import { JsonViewer } from '@/shared/ui/json-viewer'
import { MaskedValue, ShowSecretsSwitch, WithheldValue } from '@/shared/ui/masked-value/masked-value'
import { SearchField } from '@/shared/ui/search-field'
import { StateView } from '@/shared/ui/state-view'
import styles from './docker-inspect-view.module.css'
import {
  buildInspectTree,
  countInspectValues,
  filterInspectTree,
  hasInspectSecrets,
  inspectGroups,
  maskInspect,
  type InspectGroupNode,
  type InspectNode,
  type InspectValueNode
} from './inspect-tree'

type InspectView = 'fields' | 'json'
/** What every row of the tree has to know. */
type RowsState = {
  query: string
  secretsShown: boolean
  isOpen: (path: string, depth: number) => boolean
  onToggle: (path: string, open: boolean) => void
}
type Expansion = { base: 'default' | 'all' | 'none'; overrides: Record<string, boolean> }

const rowClassName = 'rounded-control px-3 py-1.5 transition-colors duration-75 hover:bg-control-hover/60'
const rowCopyClassName = 'size-6 text-foreground-muted [&_svg]:size-3.5'

/** Each level indents by 1.75rem and a 1px rule, so the key column narrows to keep every value in one column. */
const keyColumnStyle = (depth: number) =>
  ({ '--inspect-key-width': `max(6rem, calc(14rem - ${depth} * (1.75rem + 1px)))` }) as CSSProperties

const Highlight = ({ text, query }: { text: string; query: string }) => {
  const needle = query.trim().toLocaleLowerCase()
  if (!needle) return text
  const parts: ReactNode[] = []
  const haystack = text.toLocaleLowerCase()
  let start = 0
  let index = haystack.indexOf(needle)
  while (index !== -1) {
    if (index > start) parts.push(text.slice(start, index))
    parts.push(
      <mark
        key={index}
        className='rounded-xs bg-primary/25 text-foreground'
      >
        {text.slice(index, index + needle.length)}
      </mark>
    )
    start = index + needle.length
    index = haystack.indexOf(needle, start)
  }
  if (start < text.length) parts.push(text.slice(start))
  return parts
}

const ValueText = ({ item, rows }: { item: InspectValueNode; rows: RowsState }) => {
  if (item.withheld) return <WithheldValue />
  if (item.secret)
    return (
      <MaskedValue
        label={item.key}
        value={item.text}
        shown={rows.secretsShown}
      />
    )
  return (
    <Highlight
      text={item.text}
      query={rows.query}
    />
  )
}

const ValueRow = ({ item, depth, rows }: { item: InspectValueNode; depth: number; rows: RowsState }) => {
  const t = useTranslations('platformDetails.inspect')

  return (
    <div
      data-row-actions-scope
      style={keyColumnStyle(depth)}
      className={cn(rowClassName, styles.valueRow, 'grid min-w-0 items-start gap-x-4')}
    >
      <dt className='min-w-0 text-sm leading-6 text-foreground-muted [overflow-wrap:anywhere]'>
        <Highlight
          text={item.key}
          query={rows.query}
        />
      </dt>
      <dd
        className={cn(
          'col-start-1 min-w-0 font-mono text-sm leading-6 whitespace-pre-wrap tabular-nums [overflow-wrap:anywhere] sm:col-start-2 sm:row-start-1',
          item.muted ? 'text-foreground-muted' : 'text-foreground'
        )}
      >
        <ValueText
          item={item}
          rows={rows}
        />
      </dd>
      <div className='col-start-2 row-span-2 row-start-1 flex h-6 items-center sm:col-start-3 sm:row-span-1'>
        {item.copyValue ? (
          <RowActions>
            <CopyButton
              iconOnly
              aria-label={t('copyValue', { key: item.key })}
              value={item.copyValue}
              className={rowCopyClassName}
            />
          </RowActions>
        ) : null}
      </div>
    </div>
  )
}

const GroupRow = ({ item, depth, rows }: { item: InspectGroupNode; depth: number; rows: RowsState }) => {
  const t = useTranslations('platformDetails.inspect')
  const open = rows.isOpen(item.path, depth)
  return (
    <div className='min-w-0'>
      <dt
        data-row-actions-scope
        className={cn(rowClassName, styles.groupRow, 'flex min-w-0 items-center gap-2 py-0 pe-3 ps-0')}
      >
        <button
          type='button'
          aria-expanded={open}
          className={cn(
            'flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-control ps-3 text-left touch:min-h-11',
            focusRingClassName
          )}
          onClick={() => rows.onToggle(item.path, !open)}
        >
          <DisclosureChevron
            direction='right'
            open={open}
            className='size-4 text-foreground-muted'
          />
          <span className='min-w-0 text-sm font-medium [overflow-wrap:anywhere]'>
            <Highlight
              text={item.key}
              query={rows.query}
            />
          </span>
          <span className='shrink-0 text-xs text-foreground-muted'>{item.summary}</span>
        </button>
        <RowActions>
          <CopyButton
            iconOnly
            aria-label={t('copyGroup', { key: item.key })}
            value={item.copyValue}
            className={rowCopyClassName}
          />
        </RowActions>
      </dt>
      {open ? (
        <dd className='ms-5 min-w-0 border-s border-surface-border/60 ps-2'>
          <InspectRows
            nodes={item.children}
            depth={depth + 1}
            rows={rows}
          />
        </dd>
      ) : null}
    </div>
  )
}

const InspectRows = ({ nodes, depth, rows }: { nodes: InspectNode[]; depth: number; rows: RowsState }) => (
  <dl className='grid min-w-0 gap-0.5'>
    {nodes.map(item =>
      item.kind === 'value' ? (
        <ValueRow
          key={item.path}
          item={item}
          depth={depth}
          rows={rows}
        />
      ) : (
        <GroupRow
          key={item.path}
          item={item}
          depth={depth}
          rows={rows}
        />
      )
    )}
  </dl>
)

const InspectFields = ({ tree, secretsShown }: { tree: InspectNode[]; secretsShown: boolean }) => {
  const t = useTranslations('platformDetails.inspect')
  const groups = useMemo(() => inspectGroups(tree), [tree])
  const [query, setQuery] = useState('')
  const appliedQuery = useDeferredValue(query)
  const filtering = appliedQuery.trim() !== ''
  const visible = useMemo(() => filterInspectTree(tree, appliedQuery, secretsShown), [tree, appliedQuery, secretsShown])
  const [expansion, setExpansion] = useState<Expansion>({ base: 'default', overrides: {} })

  // Top-level sections start open; deeper ones stay one click away. Filtering opens every match.
  const isOpen = (path: string, depth: number) =>
    filtering ||
    (expansion.overrides[path] ?? (expansion.base === 'all' || (expansion.base === 'default' && depth === 0)))
  const allOpen = groups.every(group => isOpen(group.path, group.depth))
  const matches = countInspectValues(visible)

  return (
    <div className='grid min-w-0 gap-3'>
      <div className='flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2'>
        <SearchField
          className='min-w-0 basis-full sm:max-w-sm sm:flex-1 sm:basis-auto'
          value={query}
          placeholder={t('filterPlaceholder')}
          onValueChange={setQuery}
        />
        <span
          aria-live='polite'
          className='text-xs text-foreground-muted'
        >
          {filtering ? t('matches', { count: matches }) : null}
        </span>
        {groups.length ? (
          <Button
            type='button'
            variant='ghost'
            size='sm'
            className='ms-auto'
            disabled={filtering}
            onClick={() => setExpansion({ base: allOpen ? 'none' : 'all', overrides: {} })}
          >
            {allOpen ? t('collapseAll') : t('expandAll')}
          </Button>
        ) : null}
      </div>
      {visible.length ? (
        <InspectRows
          nodes={visible}
          depth={0}
          rows={{
            query: appliedQuery,
            secretsShown,
            isOpen,
            onToggle: (path, open) =>
              setExpansion(current => ({ ...current, overrides: { ...current.overrides, [path]: open } }))
          }}
        />
      ) : (
        <StateView
          kind='no-results'
          title={filtering ? t('noMatches') : t('empty')}
          description={filtering ? t('noMatchesHint') : undefined}
          actions={filtering ? [{ label: t('clearFilter'), onClick: () => setQuery('') }] : undefined}
        />
      )}
    </div>
  )
}

const InspectFieldsLoading = () => {
  const t = useTranslations('platformDetails.inspect')

  return (
    <div
      className='grid gap-3'
      aria-label={t('loading')}
    >
      <Skeleton className='h-9 w-full rounded-control sm:max-w-sm' />
      <div className='grid gap-3 px-3 py-1.5'>
        {Array.from({ length: 10 }, (_, index) => (
          <div
            key={index}
            className='grid grid-cols-[minmax(0,14rem)_minmax(0,1fr)] gap-4'
          >
            <Skeleton className='h-4 w-28' />
            <Skeleton className={cn('h-4', index % 3 === 0 ? 'w-1/2' : 'w-3/4')} />
          </div>
        ))}
      </div>
    </div>
  )
}

/**
 * Docker's inspect document for a container, image or network: a filterable tree of its fields,
 * with the JSON one switch away for reading as Docker returned it. Secrets stay covered in both until asked for.
 * Copying always takes the unchanged document.
 */
export const DockerInspectView = ({
  value,
  resource,
  loading = false
}: {
  value: unknown
  resource: 'container' | 'image' | 'network' | 'volume'
  loading?: boolean
}) => {
  const t = useTranslations('platformDetails.inspect')
  const tTree = useTranslations('platformDetails.inspect.tree')
  const [view, setView] = useState<InspectView>('fields')
  const [secretsShown, setSecretsShown] = useState(false)
  const tree = useMemo(() => buildInspectTree(tTree, value), [tTree, value])
  const hasSecrets = useMemo(() => hasInspectSecrets(tree), [tree])
  const title = t('title')
  const description = t('description', { resource })
  const viewOptions = [
    { value: 'fields', label: t('views.fields') },
    { value: 'json', label: t('views.json') }
  ] as const
  const viewSwitch = (
    <>
      {hasSecrets ? (
        <ShowSecretsSwitch
          shown={secretsShown}
          onShownChange={setSecretsShown}
        />
      ) : null}
      <SegmentedControl
        aria-label={t('viewLabel')}
        value={view}
        disabled={loading}
        options={viewOptions}
        onValueChange={setView}
      />
    </>
  )

  if (view === 'json')
    return (
      <JsonViewer
        title={title}
        description={description}
        value={secretsShown ? value : maskInspect(value)}
        copyValue={value}
        loading={loading}
        actions={viewSwitch}
        fullHeight
      />
    )

  return (
    <Section
      surface='plain'
      title={title}
      description={description}
      titleClassName='max-sm:flex-col max-sm:gap-3'
      className={editorSectionClassName}
      contentClassName='gap-3'
      actions={
        <>
          {viewSwitch}
          <CopyButton
            value={JSON.stringify(value, null, 2) ?? 'null'}
            disabled={loading}
          />
        </>
      }
    >
      {loading ? (
        <InspectFieldsLoading />
      ) : (
        <InspectFields
          tree={tree}
          secretsShown={secretsShown}
        />
      )}
    </Section>
  )
}
