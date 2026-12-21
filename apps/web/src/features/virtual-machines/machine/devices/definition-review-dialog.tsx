'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { IconArrowRight, IconChevronRight, IconMinus, IconPlus, IconSettings } from '@tabler/icons-react'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle
} from '@/components/ui/responsive-dialog'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { cn } from '@/lib/utils'
import { previewVirtualMachineDefinitionAction } from '@/server/orchestrator/virtual-machines/actions/machine-actions'
import {
  domainReview,
  draftReview,
  formatReviewXml,
  type ReviewField,
  type ReviewGroup
} from './definition-review-model'
import { DefinitionXmlDiff } from './definition-xml-diff'
import { deviceFieldOptions, deviceOptionLabel, xmlFieldLabel } from './xml-device-field-options'
import type { Draft, FieldValue } from './definition-draft'
import type { VirtualMachineDefinition, VirtualMachineDefinitionChange } from '@/shared/contracts/virtual-machines'

const typedXmlFields: Record<string, string> = {
  'disk.device': 'disk.device',
  'disk.target.dev': 'disk.target',
  'disk.target.bus': 'disk.bus',
  'disk.driver.type': 'disk.format',
  'disk.type': 'disk.sourceType',
  'disk.source.file': 'disk.file',
  'disk.source.pool': 'disk.pool',
  'disk.source.volume': 'disk.volume',
  'disk.readonly': 'disk.readOnly',
  'interface.mac.address': 'interface.mac',
  'interface.type': 'interface.sourceType',
  'interface.source.network': 'interface.network',
  'interface.source.bridge': 'interface.bridge',
  'interface.model.type': 'interface.model',
  'graphics.type': 'graphics.type',
  'graphics.listen.type': 'graphics.listen',
  'graphics.listen.address': 'graphics.address',
  'graphics.port': 'graphics.port'
}

const words = (value: string) => value.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, c => c.toUpperCase())

const groupTitle = (group: ReviewGroup, t: ReturnType<typeof useTranslations<'virtualMachines.machine.devices'>>) => {
  if (group.kind === 'domain') return group.name ? words(group.name) : t('editor.domainXml')
  if (group.kind === 'cpu' || group.kind === 'ram' || group.kind === 'boot') return t(`editor.${group.kind}`)
  return t(`kinds.${group.kind}`)
}

const FieldChange = ({ field, group }: { field: ReviewField; group: ReviewGroup }) => {
  const t = useTranslations('virtualMachines.machine.devices')
  const r = useTranslations('virtualMachines.machine.devices.review')
  const path = field.path.replace(/\[\d+\]/g, '')
  const xmlLabel = xmlFieldLabel(path)
  let label = words(field.path.split('.').slice(1).join(' · ') || field.path)
  if (field.source === 'resource') label = t(`resources.${path}` as never)
  else if (field.source === 'tuning') label = t(`editor.${path === 'boot' ? 'bootOrder' : path}` as never)
  else if (field.source === 'typed' && t.has(`fields.${group.kind}.${path}` as never))
    label = t(`fields.${group.kind}.${path}` as never)
  else if (xmlLabel) label = t(`xmlFields.${xmlLabel}`)
  else if (typedXmlFields[path]) label = t(`fields.${typedXmlFields[path]}` as never)
  else if (path === 'vcpu') label = t('resources.vcpus')
  else if (path === 'memory') label = t('resources.memoryMiB')
  else if (path === 'cpu.mode') label = t('editor.model')
  else if (path === 'cpu.topology.sockets') label = t('editor.sockets')
  else if (path === 'cpu.topology.threads') label = t('editor.threads')
  else if (path === 'os.boot.dev') label = t('editor.bootOrder')
  const repeated = field.path.match(/\[\d+\]/g)
  if (repeated && !label.includes('[')) label += ` ${repeated.join(' ')}`

  const value = (raw: FieldValue | undefined) => {
    if (raw === undefined || raw === null || raw === '') return r('emptyValue')
    if (typeof raw === 'boolean') return raw ? r('yes') : r('no')
    if (field.source === 'resource' && path === 'memoryMiB') return `${raw} MiB`
    if (
      typeof raw === 'string' &&
      (field.source === 'typed' || field.source === 'tuning' || deviceFieldOptions(path, raw).length)
    )
      return deviceOptionLabel(raw)
    return String(raw)
  }
  const cell = (which: 'before' | 'after') => (
    <span
      className={cn(
        'min-w-0 rounded px-2.5 py-1.5 [overflow-wrap:anywhere]',
        field[which] === undefined && 'text-foreground-muted',
        field[which] !== undefined && (which === 'before' ? 'bg-danger/10 text-danger' : 'bg-primary/10 text-primary')
      )}
      aria-label={`${r(which)} ${value(field[which])}`}
    >
      {value(field[which])}
    </span>
  )
  return (
    <div className='grid min-w-0 gap-2 px-4 py-2.5 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] sm:items-start'>
      <dt className='min-w-0 py-1.5 font-medium text-foreground-muted [overflow-wrap:anywhere]'>{label}</dt>
      {group.status === 'update' ? (
        <dd className='grid min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-2'>
          {cell('before')}
          <IconArrowRight
            aria-hidden='true'
            className='mt-2 size-4 shrink-0 text-foreground-muted'
          />
          {cell('after')}
        </dd>
      ) : (
        <dd className='min-w-0 grid'>{cell(group.status === 'add' ? 'after' : 'before')}</dd>
      )}
    </div>
  )
}

const changeIcons = { add: IconPlus, remove: IconMinus, update: IconSettings }

const Group = ({ group }: { group: ReviewGroup }) => {
  const t = useTranslations('virtualMachines.machine.devices')
  const r = useTranslations('virtualMachines.machine.devices.review')
  const title = groupTitle(group, t)
  const Icon = changeIcons[group.status]
  return (
    <section
      className='min-w-0 overflow-hidden rounded-panel border border-surface-border bg-surface-editor'
      aria-label={title}
    >
      <div className='flex items-start justify-between gap-3 px-4 py-3'>
        <div className='flex min-w-0 items-center gap-3'>
          <span
            className={cn(
              'grid size-9 shrink-0 place-items-center rounded-control bg-control text-foreground-muted',
              group.status === 'add' && 'bg-primary/15 text-primary',
              group.status === 'remove' && 'bg-danger/15 text-danger'
            )}
          >
            <Icon className='size-4' />
          </span>
          <div className='min-w-0 [overflow-wrap:anywhere]'>
            <h3 className='text-base font-medium'>{title}</h3>
            {group.name && group.name.toLowerCase() !== title.toLowerCase() ? (
              <p className='text-xs text-foreground-muted'>{group.name}</p>
            ) : null}
          </div>
        </div>
        <span
          className={cn(
            'shrink-0 rounded-full bg-control px-2.5 py-1 text-xs font-medium text-foreground-muted',
            group.status === 'add' && 'bg-primary/10 text-primary',
            group.status === 'remove' && 'bg-danger/10 text-danger'
          )}
        >
          {r(group.status)}
        </span>
      </div>
      {group.fields.length ? (
        <>
          <div className='grid min-w-0 gap-2 border-t border-surface-border px-4 pt-3 text-xs text-foreground-muted sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]'>
            <div className='hidden sm:block' />
            {group.status === 'update' ? (
              <div className='grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2'>
                <span className='px-2.5'>{r('before')}</span>
                <span className='w-4' />
                <span className='px-2.5'>{r('after')}</span>
              </div>
            ) : (
              <div className='px-2.5'>{r(group.status === 'add' ? 'after' : 'before')}</div>
            )}
          </div>
          <dl className='divide-y divide-surface-border'>
            {group.fields.map(field => (
              <FieldChange
                key={`${field.source}:${field.path}`}
                field={field}
                group={group}
              />
            ))}
          </dl>
        </>
      ) : (
        <p className='border-t border-surface-border px-4 py-3 text-xs text-foreground-muted'>{r('xmlOnly')}</p>
      )}
    </section>
  )
}

const VisualReview = ({
  groups,
  selectedId,
  onSelect,
  filter,
  onFilter
}: {
  groups: ReviewGroup[]
  selectedId: string | null
  onSelect: (id: string) => void
  filter: string
  onFilter: (filter: string) => void
}) => {
  const t = useTranslations('virtualMachines.machine.devices')
  const r = useTranslations('virtualMachines.machine.devices.review')
  const needle = filter.trim().toLowerCase()
  const visible = groups.filter(group =>
    [groupTitle(group, t), group.name, r(group.status)].some(value => value?.toLowerCase().includes(needle))
  )
  const selected = visible.find(group => group.id === selectedId) ?? visible[0]
  if (!groups.length)
    return <p className='rounded-panel bg-surface-editor p-4 text-sm text-foreground-muted'>{r('xmlOnly')}</p>
  return (
    <div className='grid min-h-0 min-w-0 flex-1 grid-rows-[minmax(0,11rem)_minmax(0,1fr)] gap-4 md:grid-cols-[16rem_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)]'>
      <div className='flex min-h-0 min-w-0 flex-col gap-2'>
        <div className='flex shrink-0 items-center justify-between gap-2 px-1 text-xs font-medium text-foreground-muted'>
          <span>{r('changeCount', { count: groups.length })}</span>
        </div>
        {groups.length > 4 ? (
          <Input
            type='search'
            aria-label={r('filter')}
            placeholder={r('filter')}
            value={filter}
            onChange={event => onFilter(event.target.value)}
          />
        ) : null}
        <ul className='scrollbar-thin min-h-0 min-w-0 flex-1 space-y-1 overflow-y-auto pe-2 [scrollbar-gutter:stable]'>
          {visible.map(group => {
            const title = groupTitle(group, t)
            const Icon = changeIcons[group.status]
            return (
              <li key={group.id}>
                <button
                  type='button'
                  aria-current={selected?.id === group.id}
                  onClick={() => onSelect(group.id)}
                  className={cn(
                    'flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-control px-3 py-2.5 text-left text-sm hover:bg-control-hover focus-visible:outline-ring focus-visible:outline-2',
                    selected?.id === group.id ? 'bg-primary/15 text-primary' : 'bg-surface-editor'
                  )}
                >
                  <Icon
                    className={cn(
                      'size-4 shrink-0 text-foreground-muted',
                      group.status === 'add' && 'text-primary',
                      group.status === 'remove' && 'text-danger'
                    )}
                  />
                  <span className='min-w-0 flex-1 [overflow-wrap:anywhere]'>
                    <span className='block font-medium'>{title}</span>
                    {group.name && group.name.toLowerCase() !== title.toLowerCase() ? (
                      <span className='line-clamp-2 block text-xs text-foreground-muted'>{group.name}</span>
                    ) : null}
                    <span
                      className={cn(
                        'block text-xs text-foreground-muted',
                        group.status === 'add' && 'text-primary',
                        group.status === 'remove' && 'text-danger'
                      )}
                    >
                      {r(group.status)}
                    </span>
                  </span>
                  <IconChevronRight className='size-4 shrink-0 text-foreground-muted' />
                </button>
              </li>
            )
          })}
        </ul>
      </div>
      <div className='scrollbar-thin min-h-0 min-w-0 overflow-y-auto pe-1 [scrollbar-gutter:stable]'>
        {selected ? (
          <Group
            key={selected.id}
            group={selected}
          />
        ) : (
          <p className='rounded-panel bg-surface-editor p-4 text-sm text-foreground-muted'>{r('noMatches')}</p>
        )}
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
  disabled,
  onClose,
  onSave
}: ReviewProps) => {
  const t = useTranslations('virtualMachines.machine.devices')
  const r = useTranslations('virtualMachines.machine.devices.review')
  const [view, setView] = useState<'settings' | 'xml'>('settings')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [filter, setFilter] = useState('')
  const preview = useQuery({
    queryKey: ['machine-definition-review', hostId, uuid, change],
    enabled: allowXml,
    retry: false,
    gcTime: 0,
    queryFn: async () => {
      const [before, after] = await Promise.all([
        previewVirtualMachineDefinitionAction(hostId, uuid, { expectedRevision: change.expectedRevision, devices: [] }),
        previewVirtualMachineDefinitionAction(hostId, uuid, change)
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
      <div className='flex h-full min-h-0 min-w-0 flex-col gap-3'>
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
          groups={groups}
          selectedId={selectedId}
          onSelect={setSelectedId}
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
      <div className='grid shrink-0 gap-2 px-1 lg:pe-9'>
        <div className='flex flex-wrap items-center justify-between gap-2'>
          <ResponsiveDialogTitle>{t('editor.review')}</ResponsiveDialogTitle>
          {allowXml ? (
            <SegmentedControl<'settings' | 'xml'>
              size='sm'
              aria-label={r('view')}
              value={view}
              onValueChange={setView}
              options={[
                { value: 'settings', label: r('settings') },
                { value: 'xml', label: 'XML' }
              ]}
            />
          ) : null}
        </div>
        <ResponsiveDialogDescription>{r('description')}</ResponsiveDialogDescription>
      </div>
      <div className='min-h-0 min-w-0 h-[min(62dvh,40rem)] overflow-hidden'>{content}</div>
      <div className='grid shrink-0 gap-3 border-t border-surface-border pt-3'>
        {definition.running ? <p className='text-sm text-foreground-muted'>{t('note')}</p> : null}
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
  <ResponsiveDialog
    open={open}
    onOpenChange={next => {
      if (!next) props.onClose()
    }}
  >
    <ResponsiveDialogContent
      dialogClassName='sm:max-w-6xl'
      drawerClassName='max-h-[90dvh]'
      className='flex max-h-[88dvh] flex-col gap-4 overflow-hidden max-lg:px-5 max-lg:pb-5'
    >
      {open ? (
        <div className='flex min-h-0 flex-col gap-4'>
          <ReviewBody {...props} />
        </div>
      ) : null}
    </ResponsiveDialogContent>
  </ResponsiveDialog>
)
