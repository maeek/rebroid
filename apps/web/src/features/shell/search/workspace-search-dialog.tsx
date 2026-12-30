'use client'

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { IconArrowUpRight, IconCompass, IconSearch } from '@tabler/icons-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DialogContent, DialogTitle } from '@/components/ui/dialog'
import { sendBff } from '@/lib/http/bff'
import { afterClosingBackEntry } from '@/lib/navigation/back-layers'
import { workspaceCatalogAreas, type WorkspaceSearchItem } from '@/shared/contracts/workspace-search'
import { hasSearchableList } from '@/shared/navigation/navigation'
import {
  rankSearchGroups,
  rankSearchItems,
  searchCategoryForArea,
  searchNameRank,
  type LocalSearchItem,
  type SearchScope
} from '@/shared/ui/workspace-search/search-context'
import { SearchResultArtwork } from './search-result-artwork'
import { SearchRunMark } from './search-run-mark'
import { useAreaName } from './use-area-name'
import { useRecentMachines } from './use-recent-machines'
import { useWorkspaceResults } from './use-workspace-results'
import motion from './workspace-search-motion.module.css'

type Props = {
  scopes: SearchScope[]
  initialScope: number
  sections: LocalSearchItem[]
  pages: LocalSearchItem[]
  pathname: string
  opener: HTMLElement | null
  onClose: () => void
}

const asOption = (
  item: WorkspaceSearchItem,
  areaName: (area: WorkspaceSearchItem['area']) => string
): LocalSearchItem => ({
  ...item,
  key: item.href,
  detail: areaName(item.area) + ' · ' + item.detail
})

type ResultGroup = {
  id: 'page' | 'elsewhere' | 'sections' | 'recent' | 'pages'
  title: string
  items: LocalSearchItem[]
}

/** How well the best name in a list matches, or infinity for an empty list. */
const bestRank = (items: LocalSearchItem[], term: string) => Math.min(...items.map(item => searchNameRank(item, term)))

function useRemoteResults(
  term: string,
  pathname: string,
  params: string,
  includeWorkspace: boolean,
  scope: SearchScope,
  scopeIndex: number
) {
  const [retry, setRetry] = useState(0)
  const [local, setLocal] = useState<{ key: string; items?: LocalSearchItem[] }>()
  const { loadItems } = scope
  const areaName = useAreaName()
  // The Machines list gives its results links, which tell them apart from the rest. The search then also finds a
  // machine that the list's filters hide.
  const exclude = workspaceCatalogAreas.find(
    area => area !== 'Devices' && searchCategoryForArea(area) === scope.category
  )
  const context = JSON.stringify([pathname, params, scopeIndex, exclude, retry])
  const key = JSON.stringify([term, context])
  const global = useWorkspaceResults(includeWorkspace ? term : '', context, exclude)
  const needLocal = Boolean(term && (loadItems || hasSearchableList(pathname)))
  const lastStarted = useRef(-Infinity)
  useEffect(() => {
    if (!needLocal) return
    const request = new AbortController()
    const { signal } = request
    const lookup = () => {
      lastStarted.current = performance.now()
      const response = loadItems
        ? loadItems(term, signal)
        : sendBff<WorkspaceSearchItem[]>('/api/bff/search/page', { pathname, params, q: term }, 'POST', signal).then(
            items => items.map(item => asOption(item, areaName))
          )
      void response.then(
        items => {
          if (!signal.aborted) setLocal({ key, items })
        },
        () => {
          if (!signal.aborted) setLocal({ key })
        }
      )
    }
    // Start the first lookup immediately and coalesce fast edits on paged sources.
    const delay = lastStarted.current + 50 - performance.now()
    const timer = delay > 0 ? window.setTimeout(lookup, delay) : undefined
    if (timer === undefined) lookup()
    return () => {
      window.clearTimeout(timer)
      request.abort()
    }
  }, [areaName, key, loadItems, needLocal, pathname, params, term])
  const here = needLocal && local?.key === key ? local : undefined
  return {
    local: here?.items,
    global: global.items,
    partial: Boolean((here && !here.items) || global.partial),
    localPending: needLocal && !here,
    pending: (needLocal && !here) || global.pending,
    retry: () => setRetry(n => n + 1)
  }
}

export function WorkspaceSearchPopup(props: Props) {
  const t = useTranslations('shell.search')
  const { opener } = props
  const input = useRef<HTMLInputElement>(null)
  const [viewport, setViewport] = useState<{ height: number; top: number }>()
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const resize = () => setViewport({ height: vv.height, top: vv.offsetTop })
    resize()
    vv.addEventListener('resize', resize)
    vv.addEventListener('scroll', resize)
    return () => {
      vv.removeEventListener('resize', resize)
      vv.removeEventListener('scroll', resize)
    }
  }, [])
  return (
    <DialogContent
      data-workspace-search-palette=''
      backdropClassName={motion.backdrop}
      showCloseButton={false}
      initialFocus={input}
      finalFocus={() => {
        const active = document.activeElement
        if (active && active !== document.body && !active.closest('[data-workspace-search-palette]')) return false
        return opener?.isConnected ? opener : null
      }}
      aria-describedby={undefined}
      style={
        viewport
          ? ({
              maxHeight: Math.max(120, viewport.height - 24),
              '--search-top': viewport.top + 8 + 'px'
            } as React.CSSProperties)
          : undefined
      }
      className={
        motion.palette +
        ' flex max-h-[85dvh] flex-col gap-0 overflow-hidden p-0 max-sm:fixed max-sm:inset-x-2 max-sm:top-[var(--search-top,0.5rem)] max-sm:w-auto sm:max-w-[40rem] sm:self-start sm:mt-[min(12dvh,7rem)] sm:p-0'
      }
    >
      <DialogTitle className='sr-only'>{t('title')}</DialogTitle>
      <WorkspaceSearchContent
        {...props}
        input={input}
      />
    </DialogContent>
  )
}

export function WorkspaceSearchContent({
  scopes,
  initialScope,
  sections,
  pages,
  pathname,
  onClose,
  input,
  shortcuts
}: Omit<Props, 'opener'> & { input: RefObject<HTMLInputElement | null>; shortcuts?: ReactNode }) {
  const t = useTranslations('shell.search')
  const router = useRouter()
  const id = useId()
  const [params] = useState(() => location.search.slice(1))
  const [scopeIndex, setScopeIndex] = useState(initialScope)
  const scope = scopes[scopeIndex]
  const inDrawer = shortcuts !== undefined
  const [query, setQuery] = useState(inDrawer ? '' : scope.value)
  const [selected, setSelected] = useState('')
  const [broaden, setBroaden] = useState(false)
  const globalEnabled = !scope.localByDefault || broaden
  const term = query.trim()
  const areaName = useAreaName()
  const remote = useRemoteResults(term, pathname, params, globalEnabled, scope, scopeIndex)
  // The drawer shows the shortcuts while the field is empty.
  const idle = inDrawer && !term
  const recent = useRecentMachines(!inDrawer && !term)
  const partial = term ? remote.partial : recent.failed
  const pending = term ? remote.pending : recent.pending
  const local = useMemo(() => (term && !scope.disabled ? (scope.items?.(term) ?? []) : []), [scope, term])
  // The page endpoint covers every matching page and the owning grid's committed facets.
  const localResults = remote.local ?? rankSearchItems(local, term, 5)
  const onPage = new Set([...local, ...localResults].map(item => item.href))
  const isElsewhere = (item: LocalSearchItem) => item.href !== pathname && !onPage.has(item.href)
  const resultGroups = (): ResultGroup[] => {
    if (idle) return []
    if (!term)
      return [
        { id: 'recent', title: t('recentMachines'), items: recent.items.filter(isElsewhere) },
        { id: 'pages', title: t('pages'), items: pages.filter(isElsewhere) }
      ]
    // Every area and the pages have places of their own.
    const catalog = workspaceCatalogAreas.map(area =>
      remote.global.filter(item => item.area === area).map(item => ({ ...asOption(item, areaName), keywords: term }))
    )
    const elsewhere = [...catalog, pages].map(items => items.filter(isElsewhere))
    const page: ResultGroup = {
      id: 'page',
      title: scope.label === t('thisPage') ? t('onThisPage') : t('inScope', { scope: scope.label }),
      items: localResults
    }
    const rest: ResultGroup = {
      id: 'elsewhere',
      title: t('elsewhere'),
      items: globalEnabled ? rankSearchGroups(elsewhere, term, 5) : []
    }
    return [
      ...(bestRank(rest.items, term) < bestRank(page.items, term) ? [rest, page] : [page, rest]),
      // Sections are known at once, so they wait for the rest and do not take its place.
      { id: 'sections', title: t('onThisPage'), items: remote.pending ? [] : rankSearchItems(sections, term, 5) }
    ]
  }
  const groups = resultGroups().filter(({ items }) => items.length > 0)
  const all = groups.flatMap(({ items }) => items)
  // The page's list keeps the order of its source, so its best name need not come first.
  const best = groups[0]?.items.find(item => searchNameRank(item, term) === bestRank(groups[0].items, term))
  const active = all.some(item => item.key === selected) ? selected : best?.key
  const emptyText = () => {
    if (pending) return all.length && !remote.localPending ? null : t('searching')
    if (all.length || partial) return null
    return globalEnabled ? t('noResults') : t('noLocalMatches')
  }
  const note = emptyText()
  const optionId = (index: number) => id + '-option-' + index
  function perform(action: () => void) {
    onClose()
    afterClosingBackEntry(action)
  }
  const keydown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!all.length || event.nativeEvent.isComposing) return
    const current = all.findIndex(item => item.key === active)
    if (event.key === 'Enter') {
      event.preventDefault()
      document.getElementById(optionId(current))?.click()
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const next = (current + (event.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length
      setSelected(all[next].key)
      document.getElementById(optionId(next))?.scrollIntoView?.({ block: 'nearest' })
    }
  }
  const renderGroup = ({ id: groupId, title, items }: ResultGroup, position: number) => (
    <div
      key={groupId}
      role='group'
      aria-label={title}
      className={position > 0 ? 'mt-2 grid gap-0.5 border-t border-surface-border pt-1' : 'grid gap-0.5'}
    >
      <div
        aria-hidden
        className='flex items-center gap-1.5 px-3 pt-3 pb-1.5 text-xs font-medium text-foreground-muted'
      >
        {groupId === 'elsewhere' && <IconCompass className='size-3.5' />}
        {title}
      </div>
      {items.map(item => {
        const props = {
          id: optionId(all.indexOf(item)),
          role: 'option',
          'aria-selected': active === item.key,
          tabIndex: -1,
          className:
            'group/option flex min-h-11 w-full items-center gap-3 rounded-control px-3 py-2 text-start hover:bg-surface-band aria-selected:bg-accent aria-selected:text-accent-foreground',
          onPointerMove: () => setSelected(item.key)
        }
        const body = (
          <>
            <SearchResultArtwork
              item={item}
              scope={groupId === 'page' ? scope : undefined}
            />
            <span className='grid min-w-0 flex-1'>
              <span className='truncate text-sm font-medium max-sm:line-clamp-2 max-sm:whitespace-normal max-sm:[overflow-wrap:anywhere]'>
                {item.title}
              </span>
              {!item.navigation && <span className='truncate text-xs text-foreground-muted'>{item.detail}</span>}
            </span>
            {item.artwork && item.href ? <SearchRunMark href={item.href} /> : null}
            <IconArrowUpRight
              className='size-4 shrink-0 text-foreground-muted opacity-0 group-hover/option:opacity-100 group-aria-selected/option:opacity-100'
              aria-hidden
            />
          </>
        )
        return item.href ? (
          <Link
            {...props}
            key={item.key}
            href={item.href}
            prefetch={false}
            onNavigate={event => {
              event.preventDefault()
              perform(() => router.push(item.href!))
            }}
          >
            {body}
          </Link>
        ) : (
          <button
            {...props}
            key={item.key}
            type='button'
            onClick={() => perform(() => item.open?.())}
          >
            {body}
          </button>
        )
      })}
    </div>
  )
  return (
    <>
      <div className='flex shrink-0 items-center gap-3 border-b border-surface-border px-3'>
        <IconSearch
          aria-hidden
          className='size-5 shrink-0 text-foreground-muted'
        />
        <input
          ref={input}
          type='text'
          role='combobox'
          aria-label={t('title')}
          aria-expanded={!idle}
          aria-controls={id}
          aria-autocomplete='list'
          aria-activedescendant={active ? optionId(all.findIndex(item => item.key === active)) : undefined}
          autoComplete='off'
          inputMode='search'
          enterKeyHint='go'
          maxLength={200}
          placeholder={t('placeholder')}
          value={query}
          onChange={event => {
            setQuery(event.target.value)
            setSelected('')
          }}
          onKeyDown={keydown}
          className='h-14 min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-foreground-muted'
        />
        {inDrawer ? (
          query && (
            <Button
              variant='ghost'
              size='sm'
              onClick={() => {
                setQuery('')
                input.current?.focus()
              }}
            >
              {t('clear')}
            </Button>
          )
        ) : (
          <Button
            type='button'
            variant='ghost'
            size='sm'
            className='min-h-11'
            onClick={onClose}
          >
            {t('close')}
          </Button>
        )}
      </div>
      {inDrawer && (
        <div
          hidden={!idle}
          className='min-h-0 overflow-y-auto pt-3'
        >
          {shortcuts}
        </div>
      )}
      {!idle && scopes.length > 1 && (
        <label className='flex shrink-0 items-center gap-2 px-4 pt-2 text-sm text-foreground-muted'>
          {t('searchIn')}
          <select
            className='min-h-11 max-w-full rounded-control bg-surface-band px-2 text-foreground'
            value={scopeIndex}
            onChange={event => {
              setScopeIndex(Number(event.target.value))
              setSelected('')
              setBroaden(false)
              input.current?.focus()
            }}
          >
            {scopes.map((option, index) => (
              <option
                key={index}
                value={index}
              >
                {option.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <div
        hidden={idle}
        className='scrollbar-thin min-h-0 overflow-y-auto overscroll-contain px-2 pb-2'
      >
        <div
          id={id}
          role='listbox'
          aria-label={t('results')}
        >
          {groups.map(renderGroup)}
          {note && (
            <p
              role='presentation'
              className='px-3 py-2 text-sm text-foreground-muted'
            >
              {note}
            </p>
          )}
        </div>
        {partial && (
          <div className='flex items-center justify-between gap-2 px-3 text-xs text-foreground-muted'>
            {t('partial')}
            <Button
              variant='ghost'
              size='sm'
              onClick={term ? remote.retry : recent.retry}
            >
              {t('retry')}
            </Button>
          </div>
        )}
      </div>
      <span
        role='status'
        className='sr-only'
      >
        {!idle && (pending ? t('statusSearching') : t('statusResults', { count: all.length }))}
      </span>
      {term && ((scope.apply && !scope.disabled) || !globalEnabled) && (
        <div className='flex shrink-0 flex-wrap justify-end gap-1 border-t border-surface-border px-3 py-2'>
          {!globalEnabled && (
            <Button
              variant='ghost'
              size='sm'
              onClick={() => setBroaden(true)}
            >
              {t('searchWorkspaceToo')}
            </Button>
          )}
          {scope.apply && !scope.disabled && (
            <Button
              variant='secondary'
              size='sm'
              className='min-h-11 min-w-0 max-w-full'
              onClick={() => perform(() => scope.apply?.(term))}
            >
              <span className='truncate'>{t('filterBy', { scope: scope.label, term })}</span>
            </Button>
          )}
        </div>
      )}
    </>
  )
}
