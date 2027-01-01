'use client'

import { useContext, useDeferredValue, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { SearchField } from '@/shared/ui/search-field'
import { WorkflowMachineTypeContext } from '../shared/workflow-machine-type'
import { groupedEntries, useRecentSteps, useShortcuts, useStepEntries, type StepEntry } from './step-entries'
import { AreaList, AreaPage, GroupSection, StepSection } from './step-lists'
import { StepRow, StepRows, stepNavigationAttribute, type StepRowActions } from './step-row'
import { searchSteps } from './step-search'
import type { WorkflowCommand } from '@/shared/contracts/workflow-steps'
import type { AssistantAreaId } from '@/shared/model/settings/assistant-rules'

export type StepPickerProps = {
  commands: readonly WorkflowCommand[]
  /** Where the step lands, in words, such as "before Wait". Empty when the surroundings say it. */
  placement: string
  /** Gets the `uses` of a step, or the name of a block. */
  onPick: (choice: string) => void
  /** A panel beside the canvas is narrow and lets steps be dragged. A drawer opens an area as a list of its own. */
  layout: 'panel' | 'popover' | 'drawer'
  /** For Replace block: leaves the blocks out and marks this step. */
  replaces?: string
  /** For what opens the picker, to put the focus into the search. */
  searchId?: string
}

/** More than this is too much to read, and another word narrows it. */
const resultLimit = 50

/** The arrow keys go through everything in the list, and what is typed there goes to the search. */
const moveFocus = (event: KeyboardEvent<HTMLElement>) => {
  const { key, currentTarget } = event
  const field = currentTarget.querySelector('input')
  const stops = [...currentTarget.querySelectorAll<HTMLElement>(`[${stepNavigationAttribute}]`)]
  const at = stops.findIndex(stop => stop === document.activeElement)
  if (at === -1) {
    if (key !== 'ArrowDown' || stops.length === 0) return
    event.preventDefault()
    stops[0].focus()
    return
  }
  const targets: Partial<Record<string, HTMLElement | null>> = {
    ArrowDown: stops[at + 1],
    ArrowUp: stops[at - 1] ?? field,
    Home: stops[0],
    End: stops.at(-1)
  }
  if (key in targets) {
    event.preventDefault()
    targets[key]?.focus()
  } else if (key.length === 1 && key !== ' ' && !event.ctrlKey && !event.metaKey && !event.altKey) field?.focus()
}

/** What needs a machine where there is none comes after all that can be added. */
const elsewhereLast = (left: StepEntry, right: StepEntry) => Number(left.elsewhere ?? 0) - Number(right.elsewhere ?? 0)

/** The one list of steps, for the library, the "+" of the canvas and Replace block. */
export function StepPicker({ commands, placement, onPick, layout, replaces, searchId }: StepPickerProps) {
  const t = useTranslations('managementSteps.picker')
  const type = useContext(WorkflowMachineTypeContext)
  const [query, setQuery] = useState('')
  const [openArea, setOpenArea] = useState<AssistantAreaId>()
  const [leftArea, setLeftArea] = useState<AssistantAreaId>()
  const listRef = useRef<HTMLDivElement>(null)
  const { recent, remember } = useRecentSteps()
  const entries = useStepEntries(commands, replaces === undefined)
  const { groups, areas } = useMemo(() => groupedEntries(entries.filter(({ elsewhere }) => !elsewhere)), [entries])
  const shortcuts = useShortcuts(entries, recent)
  const searched = useDeferredValue(query.trim())
  const results = useMemo(
    () => (searched ? searchSteps(entries, searched).toSorted(elsewhereLast) : null),
    [entries, searched]
  )
  const firstUsable = (found: readonly StepEntry[] | null) => found?.find(({ unavailable }) => !unavailable)

  const pick = (choice: string) => {
    remember(choice)
    onPick(choice)
  }
  const actions: StepRowActions = {
    onPick: pick,
    replaces,
    ...(layout === 'panel' && { drag: { onEnd: (choice, dropped) => dropped && remember(choice) } })
  }
  const list = { actions, clamped: layout === 'panel' }
  const shownArea = results === null ? areas.find(({ area }) => area === openArea) : undefined
  const toTop = () => listRef.current?.scrollTo?.({ top: 0 })

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const isInSearch = event.target instanceof HTMLInputElement
    if (event.key === 'Escape' && query) {
      // Once to clear the search, and once more to close what the picker is in.
      event.preventDefault()
      event.stopPropagation()
      setQuery('')
    } else if (event.key === 'Enter' && isInSearch && query.trim() && !event.nativeEvent.isComposing) {
      // What is typed last may not be searched for yet.
      const first = firstUsable(searchSteps(entries, query))
      if (first) pick(first.choice)
    } else moveFocus(event)
  }

  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- The keys move the focus inside.
    <div
      role='group'
      aria-label={placement ? `${t('list')}: ${placement}` : t('list')}
      className='flex min-h-0 min-w-0 flex-1 flex-col'
      onKeyDown={onKeyDown}
    >
      <div className={cn('shrink-0 p-2', layout !== 'panel' && 'px-4')}>
        <SearchField
          id={searchId}
          value={query}
          placeholder={t('search')}
          onValueChange={value => {
            setQuery(value)
            toTop()
          }}
        />
      </div>
      <span
        role='status'
        className='sr-only'
      >
        {results ? t('results', { count: results.length }) : ''}
      </span>
      <div
        ref={listRef}
        className={cn(
          'scrollbar-thin grid min-h-0 flex-1 content-start gap-4 overflow-x-hidden overflow-y-auto overscroll-contain px-2 pb-3',
          layout !== 'panel' && 'px-3'
        )}
      >
        {results ? (
          <Results
            results={results}
            query={searched}
            first={firstUsable(results)}
            {...list}
          />
        ) : null}
        {shownArea ? (
          <AreaPage
            {...list}
            area={shownArea}
            onBack={() => {
              setLeftArea(openArea)
              setOpenArea(undefined)
            }}
          />
        ) : null}
        {results || shownArea ? null : (
          <>
            <StepSection
              {...list}
              title={t('recent')}
              entries={shortcuts.recent}
            />
            <StepSection
              {...list}
              title={t('common')}
              entries={shortcuts.common}
            />
            {groups.length > 0 ? (
              <section className='grid gap-3 border-t border-surface-border/50 pt-3'>
                <h3 className='px-2 text-sm font-medium'>{type ? t('thisMachine') : t('withoutMachine')}</h3>
                {groups.map(({ group, entries: own }) => (
                  <GroupSection
                    key={group}
                    {...list}
                    group={group}
                    entries={own}
                  />
                ))}
              </section>
            ) : null}
            {areas.length > 0 ? (
              <section className='grid gap-2 border-t border-surface-border/50 pt-3'>
                <h3 className='px-2 text-sm font-medium'>{t('manage')}</h3>
                <AreaList
                  {...list}
                  areas={areas}
                  focused={leftArea}
                  onOpenArea={
                    layout === 'drawer'
                      ? area => {
                          setOpenArea(area)
                          toTop()
                        }
                      : undefined
                  }
                />
              </section>
            ) : null}
          </>
        )}
      </div>
    </div>
  )
}

function Results({
  results,
  query,
  first,
  actions,
  clamped
}: {
  results: readonly StepEntry[]
  query: string
  first: StepEntry | undefined
  actions: StepRowActions
  clamped: boolean
}) {
  const t = useTranslations('managementSteps.picker')
  if (results.length === 0)
    return (
      <div className='grid gap-1 px-2 py-4 text-sm'>
        <p className='[overflow-wrap:anywhere]'>{t('noMatch', { query })}</p>
        <p className='text-pretty text-foreground-muted'>{t('noMatchHint')}</p>
      </div>
    )
  return (
    <div className='grid gap-2'>
      <StepRows>
        {results.slice(0, resultLimit).map(entry => (
          <StepRow
            key={entry.choice}
            entry={entry}
            actions={actions}
            first={entry === first}
            clamped={clamped}
          />
        ))}
      </StepRows>
      {results.length > resultLimit ? (
        <p className='px-2 text-xs text-foreground-muted'>
          {t('limited', { shown: resultLimit, count: results.length })}
        </p>
      ) : null}
    </div>
  )
}
