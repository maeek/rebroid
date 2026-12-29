'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { IconClockHour4 } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { formatMemorySize } from '@/lib/format-bytes'
import { cn } from '@/lib/utils'
import { diskLimitText, isByteLimit, isDiskLimitField } from '@/shared/model/virtual-machines/disk-limits'
import { ChangeDialog } from '@/shared/ui/change-list/change-dialog'
import { ChangeList, ChangeTally, useChangeListLabels, type ChangeListItem } from '@/shared/ui/change-list/change-list'
import { ChangeDialogHead, type ChangeView } from './change-dialog'
import { groupTitle, reviewFieldLabel, type DevicesT } from './change-labels'
import {
  domainReview,
  draftReview,
  formatReviewXml,
  type ReviewField,
  type ReviewGroup
} from './definition-review-model'
import { DefinitionXmlDiff } from './definition-xml-diff'
import { previewDefinition } from './preview-definition'
import { deviceFieldOptions, deviceOptionLabel } from './xml-device-field-options'
import type { Draft, FieldValue } from './definition-draft'
import type { VirtualMachineDefinition, VirtualMachineDefinitionChange } from '@/shared/contracts/virtual-machines'

type ReviewT = ReturnType<typeof useTranslations<'virtualMachines.machine.devices.review'>>

const fieldValue = (raw: FieldValue | undefined, field: ReviewField, t: DevicesT, r: ReviewT): string | null => {
  const path = field.path.replace(/\[\d+\]/g, '')
  if (raw === undefined || raw === null || raw === '') return null
  if (typeof raw === 'boolean') return raw ? r('yes') : r('no')
  if (field.source === 'resource' && path === 'memoryMiB') return formatMemorySize(Number(raw) * 1024 ** 2)
  if (field.source === 'typed' && typeof raw === 'number' && isDiskLimitField(path))
    return `${diskLimitText(path, raw)} ${isByteLimit(path) ? t('detail.unitMebibytes') : t('detail.unitOperations')}`
  if (
    typeof raw === 'string' &&
    (field.source === 'typed' || field.source === 'tuning' || deviceFieldOptions(path, raw).length)
  )
    return deviceOptionLabel(raw)
  return String(raw)
}

/** A review group as a change card. */
const reviewItem = (group: ReviewGroup, t: DevicesT, r: ReviewT, tag?: string): ChangeListItem => ({
  id: group.id,
  title: groupTitle(group, t),
  subtitle: group.name,
  status: group.status,
  tag,
  emptyNote: r('xmlOnly'),
  fields: group.fields.map(field => ({
    id: `${field.source}:${field.path}`,
    label: reviewFieldLabel(field, group, t),
    before: fieldValue(field.before, field, t, r),
    after: fieldValue(field.after, field, t, r)
  }))
})

const VisualReview = ({
  definitionItems,
  tuningItems,
  running,
  filter,
  onFilter
}: {
  definitionItems: ChangeListItem[]
  tuningItems: ChangeListItem[]
  running: boolean
  filter: string
  onFilter: (filter: string) => void
}) => {
  const r = useTranslations('virtualMachines.machine.devices.review')
  const labels = useChangeListLabels()
  const needle = filter.trim().toLowerCase()
  const matches = (item: ChangeListItem) =>
    !needle ||
    [item.title, item.subtitle, labels.status[item.status], ...item.fields.map(field => field.label)].some(value =>
      value?.toLowerCase().includes(needle)
    )
  const all = [...definitionItems, ...tuningItems]
  const shownDefinition = definitionItems.filter(matches)
  const shownTuning = tuningItems.filter(matches)
  if (!all.length)
    return <p className='rounded-panel bg-surface-editor p-4 text-sm text-foreground-muted'>{r('xmlOnly')}</p>
  const grouped = definitionItems.length > 0 && tuningItems.length > 0
  return (
    <div className='flex min-h-0 min-w-0 flex-1 flex-col gap-3'>
      <div className='flex shrink-0 flex-wrap items-center justify-between gap-2 px-1'>
        <div className='flex flex-wrap items-center gap-3'>
          <span className='text-sm font-medium'>{r('changeCount', { count: all.length })}</span>
          <ChangeTally
            items={all}
            labels={labels}
          />
        </div>
        {all.length > 5 ? (
          <Input
            type='search'
            aria-label={r('filter')}
            placeholder={r('filter')}
            value={filter}
            onChange={event => onFilter(event.target.value)}
            className='w-full sm:w-56'
          />
        ) : null}
      </div>
      <div className='scrollbar-thin grid min-h-0 min-w-0 flex-1 content-start gap-5 overflow-y-auto pe-1 [scrollbar-gutter:stable]'>
        <ChangeList
          items={shownDefinition}
          labels={labels}
          heading={grouped ? r(running ? 'nextStart' : 'definition') : undefined}
        />
        <ChangeList
          items={shownTuning}
          labels={labels}
          heading={grouped ? r(running ? 'now' : 'tuning') : undefined}
        />
        {shownDefinition.length + shownTuning.length === 0 ? (
          <p className='rounded-panel bg-surface-editor p-4 text-sm text-foreground-muted'>{r('noMatches')}</p>
        ) : null}
      </div>
    </div>
  )
}

type ReviewProps = {
  hostId: string
  uuid: string
  allowXml: boolean
  definition: VirtualMachineDefinition
  draft: Draft
  change: VirtualMachineDefinitionChange
  names: Record<string, string>
  domainEdited: boolean
  localDomainBefore: string
  localDomainAfter: string
  /** The tuning changes saved with the definition; they apply to a running machine at once. */
  tuningItems: ChangeListItem[]
  disabled: boolean
  onClose: () => void
  onSave: () => void
}

const ReviewBody = ({
  hostId,
  uuid,
  allowXml,
  definition,
  draft,
  change,
  names,
  domainEdited,
  localDomainBefore,
  localDomainAfter,
  tuningItems,
  disabled,
  onClose,
  onSave
}: ReviewProps) => {
  const t = useTranslations('virtualMachines.machine.devices')
  const r = useTranslations('virtualMachines.machine.devices.review')
  const [view, setView] = useState<ChangeView>('settings')
  const [filter, setFilter] = useState('')
  const definitionChanged =
    change.devices.length > 0 ||
    change.domainXml !== undefined ||
    change.resources !== undefined ||
    change.tuning !== undefined
  const preview = useQuery({
    queryKey: ['machine-definition-review', hostId, uuid, change],
    enabled: allowXml && definitionChanged,
    retry: false,
    gcTime: 0,
    queryFn: async () => {
      const [before, after] = await Promise.all([
        previewDefinition(hostId, uuid, { expectedRevision: change.expectedRevision, devices: [] }),
        previewDefinition(hostId, uuid, change)
      ])
      if (!before?.ok || !after?.ok) throw new Error('Domain comparison unavailable')
      return { before: before.data.xml, after: after.data.xml }
    }
  })
  const fallback = draftReview(definition, draft, names)
  const groups =
    change.domainXml !== undefined && preview.data
      ? domainReview(preview.data.before, preview.data.after)
      : [...fallback, ...(domainEdited ? domainReview(localDomainBefore, localDomainAfter) : [])]
  const comparison = useMemo(() => {
    const source =
      preview.data ?? (domainEdited && preview.isError ? { before: localDomainBefore, after: localDomainAfter } : null)
    if (!source) return null
    const before = formatReviewXml(source.before)
    const after = formatReviewXml(source.after)
    return before === after && source.before !== source.after ? source : { before, after }
  }, [preview.data, preview.isError, domainEdited, localDomainBefore, localDomainAfter])
  let content: ReactNode
  if (view === 'settings') {
    content = (
      <div className='flex min-h-0 min-w-0 flex-1 flex-col gap-3'>
        {change.domainXml !== undefined && !preview.data && preview.isPending ? (
          <p
            role='status'
            className='shrink-0 text-sm text-foreground-muted'
          >
            {r('loading')}
          </p>
        ) : null}
        {change.domainXml !== undefined && preview.isError ? (
          <Notice
            tone='warning'
            title={r('previewUnavailable')}
            retry={{ onRetry: () => void preview.refetch() }}
          />
        ) : null}
        <VisualReview
          definitionItems={groups.map(group => reviewItem(group, t, r))}
          tuningItems={tuningItems}
          running={definition.running}
          filter={filter}
          onFilter={setFilter}
        />
      </div>
    )
  } else if (comparison) {
    content = (
      <div className='flex h-full min-h-0 flex-col gap-3'>
        {preview.isError ? (
          <Notice
            tone='warning'
            title={r('previewPartial')}
            retry={{ onRetry: () => void preview.refetch() }}
          />
        ) : null}
        <DefinitionXmlDiff
          before={comparison.before}
          after={comparison.after}
        />
      </div>
    )
  } else if (preview.isError) {
    content = (
      <Notice
        tone='warning'
        title={r('previewUnavailable')}
        retry={{ onRetry: () => void preview.refetch() }}
      />
    )
  } else {
    content = (
      <p
        role='status'
        className='grid min-h-40 place-items-center text-sm text-foreground-muted'
      >
        {r('loading')}
      </p>
    )
  }
  return (
    <>
      <ChangeDialogHead
        title={t('editor.review')}
        description={r('description')}
        hasXml={allowXml && definitionChanged}
        view={view}
        onViewChange={setView}
      />
      <div
        className={cn(
          'flex min-h-0 min-w-0 flex-col overflow-hidden',
          view === 'xml' ? 'h-[min(62dvh,40rem)]' : 'max-h-[min(62dvh,40rem)]'
        )}
      >
        {content}
      </div>
      <div className='grid shrink-0 gap-3 border-t border-surface-border pt-3'>
        {definition.running && definitionChanged ? (
          <p className='flex items-center gap-2 text-sm text-foreground-muted'>
            <IconClockHour4 className='size-4 shrink-0' />
            {t('note')}
          </p>
        ) : null}
        <div className='flex justify-end gap-2'>
          <Button
            variant='secondary'
            onClick={onClose}
          >
            {r('back')}
          </Button>
          <Button
            disabled={disabled}
            onClick={onSave}
          >
            {t('editor.apply')}
          </Button>
        </div>
      </div>
    </>
  )
}

export const DefinitionReviewDialog = ({ open, ...props }: ReviewProps & { open: boolean }) => (
  <ChangeDialog
    open={open}
    onOpenChange={next => {
      if (!next) props.onClose()
    }}
  >
    {open ? <ReviewBody {...props} /> : null}
  </ChangeDialog>
)
