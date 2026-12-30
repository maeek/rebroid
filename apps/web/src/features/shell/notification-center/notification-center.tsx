'use client'

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { IconArrowLeft, IconBell, IconCheck, IconChecks, IconTrash, type Icon } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useMinuteClock } from '@/hooks/use-minute-clock'
import { cn } from '@/lib/utils'
import { clearNotifications } from '@/shared/model/notifications/notification-inbox'
import { SearchField } from '@/shared/ui/search-field'
import { groupByDay, isProblem, type CenterEntry } from './entries'
import { EntryDetails } from './entry-details'
import { EntryRow } from './entry-row'
import { useJobText } from './job-text'
import { useCenterEntries, useNotificationCounts } from './use-notification-center'

export const HeaderAction = ({ label, icon: Glyph, onClick }: { label: string; icon: Icon; onClick: () => void }) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <Button
        type='button'
        variant='ghost'
        size='icon-sm'
        aria-label={label}
        className='text-foreground-muted hover:text-foreground'
        onClick={onClick}
      >
        <Glyph aria-hidden='true' />
      </Button>
    </TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>
)

const EmptyCenter = ({ withJobs }: { withJobs: boolean }) => {
  const t = useTranslations('shell.notifications')
  return (
    <div className='flex flex-col items-center gap-3 px-8 pt-5 pb-8 text-center'>
      <span
        aria-hidden='true'
        className='relative flex size-12 items-center justify-center rounded-panel bg-control text-foreground-muted ring-6 ring-foreground/3'
      >
        <IconBell
          className='size-5.5'
          stroke={1.75}
        />
        <span className='absolute -end-1 -bottom-1 flex size-4.5 items-center justify-center rounded-full bg-success text-success-foreground ring-3 ring-surface-elevated'>
          <IconCheck
            className='size-3'
            stroke={3}
          />
        </span>
      </span>
      <div className='grid gap-1'>
        <p className='text-sm font-medium'>{t('emptyTitle')}</p>
        <p className='text-sm text-foreground-muted'>{withJobs ? t('emptyWithJobs') : t('emptyDescription')}</p>
      </div>
    </div>
  )
}

const Group = ({ title, children }: { title: string | null; children: ReactNode }) => (
  <section>
    {title ? <h3 className='px-4.5 pt-3 pb-1 text-xs leading-4 text-foreground-muted'>{title}</h3> : null}
    <ul className='grid gap-0.5'>{children}</ul>
  </section>
)

type Show = 'all' | 'problems'

const useFilter = () => {
  const { titleOf, summaryOf } = useJobText()
  const [show, setShow] = useState<Show>('all')
  const [search, setSearch] = useState('')
  const wanted = search.trim().toLowerCase()
  const textOf = (entry: CenterEntry) =>
    entry.type === 'job'
      ? [titleOf(entry.job), summaryOf(entry.job), entry.job.subject, entry.job.hostName, entry.job.taskName]
      : [entry.notice.title, entry.notice.description]
  const matches = (entry: CenterEntry) =>
    (show === 'all' || isProblem(entry.tone)) &&
    (wanted === '' || textOf(entry).some(text => text?.toLowerCase().includes(wanted)))
  return { show, setShow, search, setSearch, matches, filtering: show !== 'all' || wanted !== '' }
}

/**
 * What this browser was told and what Rebroid does in the background, with the details of each. The popover of the bell
 * shows a list or one entry, and a wide panel both beside each other.
 */
export const NotificationCenter = ({
  withJobs,
  withFilter = false,
  selectedId,
  onSelect,
  onFollow,
  actions
}: {
  /** Jobs are for administrators. */
  withJobs: boolean
  withFilter?: boolean
  selectedId: string | null
  onSelect: (id: string | null) => void
  /** A link was followed. */
  onFollow: () => void
  actions?: ReactNode
}) => {
  const t = useTranslations('shell.notifications')
  const now = useMinuteClock()
  const rootRef = useRef<HTMLDivElement>(null)
  const backRef = useRef<HTMLButtonElement>(null)
  const { unread, running: runningCount, markAllRead } = useNotificationCounts(withJobs)
  const { running, ended, hasNotices, severalAgents, waiting, failed, retry, earlier } = useCenterEntries(withJobs)
  const filter = useFilter()
  // Entries already there when the list opened appear with it, and only later ones fade in.
  const [initialIds] = useState(() => new Set([...running, ...ended].map(({ id }) => id)))

  const selected = [...running, ...ended].find(({ id }) => id === selectedId)
  const shownRunning = running.filter(filter.matches)
  const shownEnded = ended.filter(filter.matches)
  const empty = running.length + ended.length === 0 && !waiting && !failed

  // The list and the details take each other's place in a narrow panel, and the focus goes with the person.
  const shownId = selected?.id ?? null
  const previousId = useRef(shownId)
  useLayoutEffect(() => {
    const before = previousId.current
    previousId.current = shownId
    if (before === shownId || !rootRef.current) return
    if (shownId !== null) backRef.current?.focus()
    else rootRef.current.querySelector<HTMLElement>(`[data-entry="${CSS.escape(before ?? '')}"]`)?.focus()
  }, [shownId])

  const row = (entry: CenterEntry) => (
    <EntryRow
      key={entry.id}
      entry={entry}
      now={now}
      withHost={severalAgents}
      selected={entry.id === shownId}
      entering={!waiting && !initialIds.has(entry.id)}
      onOpen={() => onSelect(entry.id)}
    />
  )

  return (
    <div
      ref={rootRef}
      className='@container flex min-h-0 flex-1 flex-col'
    >
      <div className='flex min-h-13 shrink-0 items-center gap-2 py-2 ps-4.5 pe-2'>
        {selected ? (
          <Button
            ref={backRef}
            type='button'
            variant='ghost'
            size='sm'
            className='-ms-2.5 @min-[44rem]:hidden'
            onClick={() => onSelect(null)}
          >
            <IconArrowLeft className='size-4' />
            {t('back')}
          </Button>
        ) : null}
        <div className={cn('flex min-w-0 flex-wrap items-center gap-2', selected && 'hidden @min-[44rem]:flex')}>
          <h2 className='text-sm font-medium'>{t('title')}</h2>
          {runningCount > 0 ? <Badge variant='info'>{t('runningCount', { count: runningCount })}</Badge> : null}
          {unread > 0 ? (
            <span className='rounded-control bg-primary/14 px-2 text-xs leading-5 font-medium text-primary'>
              {t('newCount', { count: unread })}
            </span>
          ) : null}
        </div>
        <div className='ms-auto flex items-center gap-0.5'>
          {unread > 0 ? (
            <HeaderAction
              label={t('markAllRead')}
              icon={IconChecks}
              onClick={markAllRead}
            />
          ) : null}
          {hasNotices ? (
            <HeaderAction
              label={withJobs ? t('clearNotices') : t('clearAll')}
              icon={IconTrash}
              onClick={clearNotifications}
            />
          ) : null}
          {actions}
        </div>
      </div>
      <div className='flex min-h-0 flex-1'>
        <div
          className={cn(
            'flex min-h-0 min-w-0 flex-1 flex-col @min-[44rem]:max-w-96 @min-[44rem]:border-e @min-[44rem]:border-surface-border/50',
            selected && 'hidden @min-[44rem]:flex'
          )}
        >
          {withFilter && !empty ? (
            <div className='grid gap-2 px-4 pt-1 pb-2'>
              <SearchField
                value={filter.search}
                placeholder={t('search')}
                onValueChange={filter.setSearch}
              />
              <SegmentedControl<Show>
                size='sm'
                aria-label={t('show.label')}
                className='self-start justify-self-start'
                value={filter.show}
                options={[
                  { value: 'all', label: t('show.all') },
                  { value: 'problems', label: t('show.problems') }
                ]}
                onValueChange={filter.setShow}
              />
            </div>
          ) : null}
          <div className='scrollbar-thin min-h-0 flex-1 overflow-y-auto overscroll-contain pb-3'>
            {failed ? (
              <div
                role='status'
                className='flex items-center justify-between gap-3 px-4.5 py-2 text-sm text-foreground-muted'
              >
                {t('jobsFailed')}
                <Button
                  type='button'
                  variant='secondary'
                  size='sm'
                  onClick={retry}
                >
                  {t('details.retry')}
                </Button>
              </div>
            ) : null}
            {empty ? <EmptyCenter withJobs={withJobs} /> : null}
            {shownRunning.length > 0 ? <Group title={t('running')}>{shownRunning.map(row)}</Group> : null}
            {waiting ? (
              <div className='grid gap-2 px-4.5 pt-3'>
                <Skeleton className='h-14 rounded-control' />
                <Skeleton className='h-14 rounded-control' />
              </div>
            ) : null}
            {groupByDay(shownEnded, now).map(({ label, entries }) => (
              <Group
                key={label ?? 'all'}
                title={label && t(`day.${label}`)}
              >
                {entries.map(row)}
              </Group>
            ))}
            {filter.filtering && shownRunning.length + shownEnded.length === 0 ? (
              <p className='px-4.5 py-6 text-center text-sm text-foreground-muted'>{t('noMatches')}</p>
            ) : null}
            {earlier.hasMore ? (
              <div className='grid justify-items-center gap-1 pt-3'>
                {earlier.state === 'failed' ? <p className='text-sm text-foreground-muted'>{t('jobsFailed')}</p> : null}
                <Button
                  type='button'
                  variant='ghost'
                  size='sm'
                  disabled={earlier.state === 'loading'}
                  onClick={() => void earlier.load()}
                >
                  {t('earlierJobs')}
                </Button>
              </div>
            ) : null}
          </div>
        </div>
        <div
          className={cn(
            'scrollbar-thin min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain',
            !selected && 'hidden @min-[44rem]:block'
          )}
        >
          {selected ? (
            <EntryDetails
              entry={selected}
              onFollow={onFollow}
            />
          ) : (
            <p className='px-6 py-10 text-center text-sm text-foreground-muted'>{t('chooseEntry')}</p>
          )}
        </div>
      </div>
    </div>
  )
}
