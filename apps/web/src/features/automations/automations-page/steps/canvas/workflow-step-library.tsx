'use client'

import { useMemo, useState, type DragEvent } from 'react'
import {
  IconLayoutSidebarLeftCollapse,
  IconLayoutSidebarLeftExpand,
  IconPlus,
  IconSearch,
  IconStar,
  type Icon
} from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from '@/components/ui/drawer'
import { Input } from '@/components/ui/input'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import {
  STEP_DRAG_TYPE,
  stepGroupIcons,
  stepGroupToneClassName,
  stepPaletteGroups,
  type StepGroup,
  type StepPaletteItem
} from '../catalog/automation-step-palette'
import { canvasPanelTopClassName, CanvasPanel, canvasPanelMaxHeightClassName } from './canvas-panel'
import { setWorkflowLibraryOpen, useWorkflowLibraryOpen } from './use-workflow-library-open'
import type { AutomationCommand } from '@/shared/contracts/automation'

const matches = (item: StepPaletteItem, query: string) =>
  `${item.label} ${item.description} ${item.keywords} ${item.group}`.toLowerCase().includes(query)

const suggestedTab = 'Suggested'
type LibraryTab = StepGroup | typeof suggestedTab

/** Steps most workflows start from, shown first until recent choices take their place. */
const suggestedChoices = [
  'android.launchPackage',
  'android.tapText',
  'android.inputText',
  'android.waitForText',
  'android.wait',
  'condition',
  'repeat',
  'ref'
]
const maxSuggested = 8
const recentStepsKey = 'rebroid.workflow.recent-steps'

const readRecentSteps = (): string[] => {
  try {
    const parsed: unknown = JSON.parse(globalThis.localStorage?.getItem(recentStepsKey) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

const rememberRecentStep = (choice: string) => {
  try {
    const recent = [choice, ...readRecentSteps().filter(item => item !== choice)].slice(0, maxSuggested)
    globalThis.localStorage?.setItem(recentStepsKey, JSON.stringify(recent))
  } catch {
    // Private windows may refuse storage; suggestions then stay the defaults.
  }
}

function LibraryItem({
  item,
  draggable,
  onAdd
}: {
  item: StepPaletteItem
  draggable: boolean
  onAdd: (choice: string) => void
}) {
  const GroupIcon = stepGroupIcons[item.group]
  return (
    <li className='min-w-0'>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type='button'
            draggable={draggable}
            data-step-choice={item.choice}
            aria-label={`Add ${item.label}`}
            className='flex h-full min-h-12 w-full min-w-0 cursor-grab items-center gap-2 rounded-control border border-surface-border/60 bg-surface-elevated px-2 py-1.5 text-left transition-[background-color,border-color] duration-150 ease-out hover:border-surface-border hover:bg-control-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing touch:min-h-14'
            onDragStart={(event: DragEvent) => {
              event.dataTransfer.setData(STEP_DRAG_TYPE, item.choice)
              event.dataTransfer.effectAllowed = 'copy'
            }}
            onClick={() => onAdd(item.choice)}
          >
            <span
              className={cn(
                'flex size-6 shrink-0 items-center justify-center rounded-control',
                stepGroupToneClassName(item.group)
              )}
            >
              <GroupIcon
                aria-hidden
                className='size-3.5'
              />
            </span>
            <span className='line-clamp-2 min-w-0 text-xs/4 font-medium'>{item.label}</span>
          </button>
        </TooltipTrigger>
        <TooltipContent
          side='right'
          className='max-w-72'
        >
          <span className='block font-medium'>{item.label}</span>
          {item.description ? <span className='block text-pretty'>{item.description}</span> : null}
          {draggable ? (
            <span className='mt-1 block opacity-75'>
              Drag it onto the canvas, or click to add it after the selected step.
            </span>
          ) : null}
        </TooltipContent>
      </Tooltip>
    </li>
  )
}

function ItemGrid({
  items,
  draggable,
  onAdd,
  label
}: {
  items: StepPaletteItem[]
  draggable: boolean
  onAdd: (choice: string) => void
  label: string
}) {
  return (
    <ul
      aria-label={label}
      className='grid grid-cols-2 gap-1.5'
    >
      {items.map(item => (
        <LibraryItem
          key={item.choice}
          item={item}
          draggable={draggable}
          onAdd={onAdd}
        />
      ))}
    </ul>
  )
}

function SearchResults({
  items,
  query,
  draggable,
  onAdd
}: {
  items: StepPaletteItem[]
  query: string
  draggable: boolean
  onAdd: (choice: string) => void
}) {
  if (!items.length) return <p className='px-2 py-4 text-sm text-foreground-muted'>No step matches “{query}”.</p>
  return (
    <ItemGrid
      items={items}
      draggable={draggable}
      onAdd={onAdd}
      label={`Steps matching ${query}`}
    />
  )
}

/**
 * Search, then one group at a time as a grid of tiles, so a group fits without scrolling. Suggested comes first: the
 * steps chosen most recently, filled up with common ones.
 */
function LibraryList({
  commands,
  draggable,
  tab,
  onTabChange,
  onAdd
}: {
  commands: AutomationCommand[]
  draggable: boolean
  tab: LibraryTab
  onTabChange: (tab: LibraryTab) => void
  onAdd: (choice: string) => void
}) {
  const [query, setQuery] = useState('')
  const groups = useMemo(() => stepPaletteGroups(commands), [commands])
  const itemByChoice = useMemo(
    () => new Map(groups.flatMap(entry => entry.items.map(item => [item.choice, item] as const))),
    [groups]
  )
  // Read once per open, so the grid does not reshuffle while steps are being added.
  const [recent] = useState(readRecentSteps)
  const suggested = useMemo(
    () =>
      Array.from(new Set([...recent, ...suggestedChoices]))
        .map(choice => itemByChoice.get(choice))
        .filter(item => item !== undefined)
        .slice(0, maxSuggested),
    [itemByChoice, recent]
  )
  const needle = query.trim().toLowerCase()
  const found = needle ? groups.flatMap(entry => entry.items.filter(item => matches(item, needle))) : []
  const tabs: Array<{ tab: LibraryTab; Icon: Icon }> = [
    { tab: suggestedTab, Icon: IconStar },
    ...groups.map(({ group }) => ({ tab: group, Icon: stepGroupIcons[group] }))
  ]
  const shown = tab === suggestedTab ? suggested : (groups.find(entry => entry.group === tab)?.items ?? suggested)
  return (
    <div className='grid gap-3 p-2'>
      <div className='relative'>
        <IconSearch
          aria-hidden
          className='pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-foreground-muted'
        />
        <Input
          type='search'
          aria-label='Search steps'
          placeholder='Search steps'
          value={query}
          className='pl-8'
          onChange={event => setQuery(event.target.value)}
        />
      </div>
      {needle ? (
        <SearchResults
          items={found}
          query={query}
          draggable={draggable}
          onAdd={onAdd}
        />
      ) : (
        <>
          <div
            role='tablist'
            aria-label='Step groups'
            className='flex flex-wrap gap-1'
          >
            {tabs.map(({ tab: item, Icon }) => (
              <Tooltip key={item}>
                <TooltipTrigger asChild>
                  <button
                    type='button'
                    role='tab'
                    aria-selected={tab === item}
                    aria-label={item}
                    className={cn(
                      'flex size-8 items-center justify-center rounded-control text-foreground-muted transition-colors duration-150 ease-out hover:bg-control-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch:size-11',
                      tab === item && 'bg-primary/12 text-primary hover:bg-primary/16 hover:text-primary'
                    )}
                    onClick={() => onTabChange(item)}
                  >
                    <Icon
                      aria-hidden
                      className='size-4'
                    />
                  </button>
                </TooltipTrigger>
                <TooltipContent side='bottom'>{item}</TooltipContent>
              </Tooltip>
            ))}
          </div>
          <div
            role='tabpanel'
            aria-label={tab}
            className='grid gap-2'
          >
            <h3 className='px-0.5 text-xs font-medium text-foreground-muted'>{tab}</h3>
            <ItemGrid
              items={shown}
              draggable={draggable}
              onAdd={onAdd}
              label={tab}
            />
          </div>
        </>
      )}
    </div>
  )
}

/**
 * The steps people can add, grouped like the catalog. On xl it floats on the left of the canvas and folds into a strip
 * of group icons; items drag onto the canvas or add after the selected step on click. Smaller screens open it in a
 * drawer: from a button on the canvas, or on phones from the editor bar that replaces the bottom navigation.
 */
export function WorkflowStepLibrary({
  isDesktop,
  commands,
  panelRef,
  drawerOpen,
  onDrawerOpenChange,
  onAdd
}: {
  isDesktop: boolean
  commands: AutomationCommand[]
  panelRef?: (element: HTMLElement | null) => void
  drawerOpen: boolean
  onDrawerOpenChange: (open: boolean) => void
  onAdd: (choice: string) => void
}) {
  const open = useWorkflowLibraryOpen()
  const [tab, setTab] = useState<LibraryTab>(suggestedTab)
  const groups = useMemo(() => stepPaletteGroups(commands), [commands])
  const add = (choice: string) => {
    rememberRecentStep(choice)
    onAdd(choice)
  }

  if (!isDesktop) {
    return (
      <>
        {/* Phones add steps from the editor bar in place of the bottom navigation. */}
        <Button
          type='button'
          variant='secondary'
          size='sm'
          className='absolute top-2 left-2 z-10 touch:min-h-11 max-lg:hidden'
          onClick={() => onDrawerOpenChange(true)}
        >
          <IconPlus
            aria-hidden
            className='size-4'
          />
          Add step
        </Button>
        <Drawer
          open={drawerOpen}
          onOpenChange={onDrawerOpenChange}
        >
          <DrawerContent className='max-h-[88dvh] overflow-hidden'>
            <DrawerTitle className='px-4 pt-4 text-base font-medium'>Add step</DrawerTitle>
            <DrawerDescription className='sr-only'>Choose a step to add after the selected step.</DrawerDescription>
            <div className='scrollbar-thin min-h-0 overflow-y-auto px-2 pb-4'>
              <LibraryList
                commands={commands}
                draggable={false}
                tab={tab}
                onTabChange={setTab}
                onAdd={choice => {
                  onDrawerOpenChange(false)
                  add(choice)
                }}
              />
            </div>
          </DrawerContent>
        </Drawer>
      </>
    )
  }

  const position = cn('fixed left-[calc(var(--shell-sidebar-offset)+0.5rem)] z-30', canvasPanelTopClassName)
  if (!open) {
    return (
      <nav
        ref={panelRef}
        aria-label='Step library'
        className={cn(
          position,
          canvasPanelMaxHeightClassName,
          'grid w-12 justify-items-center gap-1 rounded-panel bg-surface-navigation p-1.5'
        )}
      >
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          aria-label='Show step library'
          title='Show step library'
          onClick={() => setWorkflowLibraryOpen(true)}
        >
          <IconLayoutSidebarLeftExpand
            aria-hidden
            className='size-4'
          />
        </Button>
        <span
          aria-hidden
          className='my-0.5 h-px w-6 bg-surface-border/60'
        />
        {groups.map(({ group }) => {
          const GroupIcon = stepGroupIcons[group]
          return (
            <Button
              key={group}
              type='button'
              variant='ghost'
              size='icon-sm'
              aria-label={`Show ${group} steps`}
              title={group}
              onClick={() => {
                setTab(group)
                setWorkflowLibraryOpen(true)
              }}
            >
              <GroupIcon
                aria-hidden
                className='size-4'
              />
            </Button>
          )
        })}
      </nav>
    )
  }
  return (
    <CanvasPanel
      ref={panelRef}
      label='Step library'
      title='Steps'
      dismissLabel='Fold step library'
      DismissIcon={IconLayoutSidebarLeftCollapse}
      onDismiss={() => setWorkflowLibraryOpen(false)}
      className={cn(position, 'w-72')}
    >
      <LibraryList
        commands={commands}
        draggable
        tab={tab}
        onTabChange={setTab}
        onAdd={add}
      />
    </CanvasPanel>
  )
}
