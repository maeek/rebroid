'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { IconChevronLeft } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DisclosureChevron } from '@/components/ui/disclosure'
import { useActionGroupLabel } from '@/i18n/catalog'
import { cn } from '@/lib/utils'
import { areaIcons } from '@/shared/ui/rule-areas/area-icons'
import { StepRow, StepRows, stepNavigationAttribute, type StepRowActions } from './step-row'
import type { StepEntry, StepGroups } from './step-entries'
import type { AssistantAreaId } from '@/shared/model/settings/assistant-rules'
import type { AutomationActionGroup } from '@/shared/model/workflow-action-presentation'

type Area = StepGroups['areas'][number]
type ListProps = { actions: StepRowActions; clamped: boolean }

const headingClassName = 'px-2 pb-1 text-xs font-medium text-foreground-muted'

const Rows = ({
  entries,
  reasonAbove,
  actions,
  clamped
}: ListProps & { entries: readonly StepEntry[]; reasonAbove?: boolean }) => (
  <StepRows>
    {entries.map(entry => (
      <StepRow
        key={entry.choice}
        entry={entry}
        actions={actions}
        reasonAbove={reasonAbove}
        clamped={clamped}
      />
    ))}
  </StepRows>
)

/** Steps under a small heading. */
export function StepSection({ title, entries, ...list }: ListProps & { title: string; entries: readonly StepEntry[] }) {
  const id = useId()
  if (entries.length === 0) return null
  return (
    <section aria-labelledby={id}>
      <h3
        id={id}
        className={headingClassName}
      >
        {title}
      </h3>
      <Rows
        {...list}
        entries={entries}
      />
    </section>
  )
}

/** The steps of one group, such as those for files. */
export function GroupSection({
  group,
  entries,
  ...list
}: ListProps & { group: AutomationActionGroup; entries: readonly StepEntry[] }) {
  const label = useActionGroupLabel()
  return (
    <StepSection
      {...list}
      title={label(group)}
      entries={entries}
    />
  )
}

/** What changes something comes first, then what only reads, and what hardly anybody looks for is folded away. */
function AreaSteps({ area, ...list }: ListProps & { area: Area }) {
  const t = useTranslations('managementSteps.picker')
  const [more, setMore] = useState(false)
  const reasonAbove = area.unavailable !== undefined
  return (
    <div className='grid gap-2'>
      <Rows
        {...list}
        reasonAbove={reasonAbove}
        entries={area.changes}
      />
      {area.reads.length > 0 ? (
        <div>
          {area.changes.length > 0 ? <h4 className={headingClassName}>{t('reading')}</h4> : null}
          <Rows
            {...list}
            reasonAbove={reasonAbove}
            entries={area.reads}
          />
        </div>
      ) : null}
      {area.rare.length > 0 ? (
        <div>
          <button
            type='button'
            {...{ [stepNavigationAttribute]: '' }}
            aria-expanded={more}
            className='touch-control flex min-h-8 w-full items-center gap-2 rounded-control px-2 text-left text-xs font-medium text-foreground-muted transition-colors duration-150 ease-out hover:bg-control-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring'
            onClick={() => setMore(!more)}
          >
            <DisclosureChevron
              open={more}
              direction='right'
              className='size-3.5'
            />
            <span className='flex-1'>{t('more')}</span>
            <span className='tabular-nums'>{area.rare.length}</span>
          </button>
          {more ? (
            <Rows
              {...list}
              reasonAbove={reasonAbove}
              entries={area.rare}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/** The areas of what Rebroid manages. Each opens in place, or as a list of its own where there is little room. */
export function AreaList({
  areas,
  onOpenArea,
  focused,
  ...list
}: ListProps & {
  areas: readonly Area[]
  /** Opens the area as a list of its own instead of in place. */
  onOpenArea?: (area: AssistantAreaId) => void
  /** The area that gets the focus, after its own list was closed. */
  focused?: AssistantAreaId
}) {
  const names = useTranslations('settingsAssistants.area')
  const [open, setOpen] = useState<readonly AssistantAreaId[]>([])
  const listId = useId()
  const focusedRef = useRef<HTMLButtonElement>(null)
  useEffect(() => focusedRef.current?.focus(), [])
  return (
    <ul className='grid gap-0.5'>
      {areas.map(area => {
        const Icon = areaIcons[area.area]
        const isOpen = !onOpenArea && open.includes(area.area)
        const contentId = `${listId}-${area.area}`
        return (
          <li key={area.area}>
            <button
              ref={area.area === focused ? focusedRef : undefined}
              type='button'
              {...{ [stepNavigationAttribute]: '' }}
              aria-expanded={onOpenArea ? undefined : isOpen}
              aria-controls={isOpen ? contentId : undefined}
              className='flex w-full min-w-0 items-center gap-2.5 rounded-control px-2 py-1.5 text-left transition-colors duration-150 ease-out hover:bg-control-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring touch:min-h-11'
              onClick={() => {
                if (onOpenArea) onOpenArea(area.area)
                else setOpen(isOpen ? open.filter(id => id !== area.area) : [...open, area.area])
              }}
            >
              <span className='flex size-7 shrink-0 items-center justify-center rounded-control bg-foreground/8 text-foreground-muted'>
                <Icon className='size-4' />
              </span>
              <span className='grid min-w-0 flex-1'>
                <span className='text-sm [overflow-wrap:anywhere]'>{names(`${area.area}.name`)}</span>
                {area.unavailable ? (
                  <span className='text-xs text-pretty text-foreground-muted'>{area.unavailable}</span>
                ) : null}
              </span>
              <span className='text-xs text-foreground-muted tabular-nums'>{area.count}</span>
              <DisclosureChevron
                open={isOpen}
                direction='right'
                className='size-4 shrink-0 text-foreground-muted'
              />
            </button>
            {isOpen ? (
              <div
                id={contentId}
                className={cn('pt-0.5 pb-2', list.clamped ? 'pl-1' : 'pl-3')}
              >
                <AreaSteps
                  {...list}
                  area={area}
                />
              </div>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}

/** One area as a list of its own, with a way back to all steps. */
export function AreaPage({ area, onBack, ...list }: ListProps & { area: Area; onBack: () => void }) {
  const t = useTranslations('managementSteps.picker')
  const names = useTranslations('settingsAssistants.area')
  const backRef = useRef<HTMLButtonElement>(null)
  useEffect(() => backRef.current?.focus(), [])
  return (
    <section
      aria-label={names(`${area.area}.name`)}
      className='grid gap-2'
    >
      <Button
        ref={backRef}
        type='button'
        variant='ghost'
        className='touch-control justify-self-start px-2'
        {...{ [stepNavigationAttribute]: '' }}
        onClick={onBack}
      >
        <IconChevronLeft
          aria-hidden
          className='size-4'
        />
        {t('back')}
      </Button>
      <div className='px-2'>
        <h3 className='text-base font-medium'>{names(`${area.area}.name`)}</h3>
        {area.unavailable ? <p className='text-sm text-pretty text-foreground-muted'>{area.unavailable}</p> : null}
      </div>
      <AreaSteps
        {...list}
        area={area}
      />
    </section>
  )
}
