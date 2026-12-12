'use client'

import { useMemo, useRef, useState, type DragEvent, type RefObject } from 'react'
import { IconLayoutSidebarLeftCollapse, IconLayoutSidebarLeftExpand, IconPlus, IconSearch } from '@tabler/icons-react'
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
    <li>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type='button'
            draggable={draggable}
            data-step-choice={item.choice}
            aria-label={`Add ${item.label}`}
            className='flex w-full min-w-0 cursor-grab items-center gap-2.5 rounded-control px-2 py-1.5 text-left transition-colors duration-150 ease-out hover:bg-control-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing touch:min-h-11'
            onDragStart={(event: DragEvent) => {
              event.dataTransfer.setData(STEP_DRAG_TYPE, item.choice)
              event.dataTransfer.effectAllowed = 'copy'
            }}
            onClick={() => onAdd(item.choice)}
          >
            <span
              className={cn(
                'flex size-7 shrink-0 items-center justify-center rounded-control',
                stepGroupToneClassName(item.group)
              )}
            >
              <GroupIcon
                aria-hidden
                className='size-4'
              />
            </span>
            <span className='grid min-w-0'>
              <span className='truncate text-sm'>{item.label}</span>
              {item.description ? (
                <span className='truncate text-xs text-foreground-muted'>{item.description}</span>
              ) : null}
            </span>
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

function LibraryList({
  commands,
  draggable,
  onAdd,
  groupRefs
}: {
  commands: AutomationCommand[]
  draggable: boolean
  onAdd: (choice: string) => void
  groupRefs?: RefObject<Map<StepGroup, HTMLElement>>
}) {
  const [query, setQuery] = useState('')
  const groups = useMemo(() => stepPaletteGroups(commands), [commands])
  const needle = query.trim().toLowerCase()
  const visible = needle
    ? groups
        .map(entry => ({ ...entry, items: entry.items.filter(item => matches(item, needle)) }))
        .filter(entry => entry.items.length > 0)
    : groups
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
      {visible.length === 0 ? (
        <p className='px-2 py-4 text-sm text-foreground-muted'>No step matches “{query}”.</p>
      ) : null}
      {visible.map(({ group, items }) => (
        <section
          key={group}
          ref={element => {
            if (element) groupRefs?.current.set(group, element)
            else groupRefs?.current.delete(group)
          }}
          aria-label={group}
          className='grid gap-0.5'
        >
          <h3 className='px-2 pb-1 text-xs font-medium text-foreground-muted'>{group}</h3>
          <ul className='grid gap-0.5'>
            {items.map(item => (
              <LibraryItem
                key={item.choice}
                item={item}
                draggable={draggable}
                onAdd={onAdd}
              />
            ))}
          </ul>
        </section>
      ))}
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
  const groupRefs = useRef(new Map<StepGroup, HTMLElement>())
  const groups = useMemo(() => stepPaletteGroups(commands), [commands])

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
                onAdd={choice => {
                  onDrawerOpenChange(false)
                  onAdd(choice)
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
                setWorkflowLibraryOpen(true)
                requestAnimationFrame(() => groupRefs.current.get(group)?.scrollIntoView({ block: 'start' }))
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
        onAdd={onAdd}
        groupRefs={groupRefs}
      />
    </CanvasPanel>
  )
}
