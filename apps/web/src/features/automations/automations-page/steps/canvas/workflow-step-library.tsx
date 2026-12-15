'use client'

import { useState, type DragEvent } from 'react'
import { IconLayoutSidebarLeftCollapse, IconLayoutSidebarLeftExpand, IconPlus, IconSearch } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle
} from '@/components/ui/responsive-dialog'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useActionGroupLabel } from '@/i18n/catalog'
import { cn } from '@/lib/utils'
import {
  STEP_DRAG_TYPE,
  stepGroupIcons,
  stepGroupToneClassName,
  useStepPaletteGroups,
  type StepGroup,
  type StepPaletteItem
} from '../catalog/automation-step-palette'
import { canvasPanelTopClassName, CanvasPanel, canvasPanelMaxHeightClassName } from './canvas-panel'
import { setWorkflowLibraryOpen, useWorkflowLibraryOpen } from './use-workflow-library-open'
import type { AutomationCommand } from '@/shared/contracts/automation'

const matches = (item: StepPaletteItem, groupLabel: string, query: string) =>
  `${item.label} ${item.description} ${item.keywords} ${item.group} ${groupLabel}`.toLowerCase().includes(query)

/** The full height under the toolbar, so the library reads as a sidebar of the canvas rather than a card on it. */
const fullHeightClassName = 'h-[calc(100dvh-var(--workflow-toolbar-height)-1rem)]'

function LibraryItem({
  item,
  draggable,
  onAdd,
  onDragStart,
  onDragEnd
}: {
  item: StepPaletteItem
  draggable: boolean
  onAdd: (choice: string) => void
  onDragStart?: () => void
  onDragEnd?: () => void
}) {
  const t = useTranslations('automationSteps.library')
  const GroupIcon = stepGroupIcons[item.group]
  return (
    <li>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type='button'
            draggable={draggable}
            data-step-choice={item.choice}
            aria-label={t('addItem', { step: item.label })}
            className='flex w-full min-w-0 cursor-grab items-center gap-2.5 rounded-control px-2 py-1.5 text-left transition-colors duration-150 ease-out hover:bg-control-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing touch:min-h-11'
            onDragStart={(event: DragEvent) => {
              event.dataTransfer.setData(STEP_DRAG_TYPE, item.choice)
              event.dataTransfer.effectAllowed = 'copy'
              onDragStart?.()
            }}
            onDragEnd={onDragEnd}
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
          {draggable ? <span className='mt-1 block opacity-75'>{t('dragHint')}</span> : null}
        </TooltipContent>
      </Tooltip>
    </li>
  )
}

function ItemList({
  items,
  draggable,
  onAdd,
  onDragStart,
  onDragEnd
}: {
  items: StepPaletteItem[]
  draggable: boolean
  onAdd: (choice: string) => void
  onDragStart?: () => void
  onDragEnd?: () => void
}) {
  return (
    <ul className='grid gap-0.5'>
      {items.map(item => (
        <LibraryItem
          key={item.choice}
          item={item}
          draggable={draggable}
          onAdd={onAdd}
          onDragStart={onDragStart}
          onDragEnd={onDragEnd}
        />
      ))}
    </ul>
  )
}

/** Search above every group, each under its heading, so the whole library scrolls as one list. */
function LibraryList({
  commands,
  draggable,
  stickySearchClassName,
  onAdd
}: {
  commands: AutomationCommand[]
  draggable: boolean
  stickySearchClassName?: string
  onAdd: (choice: string) => void
}) {
  const t = useTranslations('automationSteps.library')
  const groupLabel = useActionGroupLabel()
  const [query, setQuery] = useState('')
  const groups = useStepPaletteGroups(commands)
  const needle = query.trim().toLowerCase()
  const visible = needle
    ? groups
        .map(entry => ({
          ...entry,
          items: entry.items.filter(item => matches(item, groupLabel(entry.group), needle))
        }))
        .filter(entry => entry.items.length > 0)
    : groups
  return (
    <div className='grid gap-3 px-2 pb-2'>
      <div className={cn('relative pt-2', stickySearchClassName)}>
        <IconSearch
          aria-hidden
          className='pointer-events-none absolute top-[calc(50%+0.25rem)] left-2.5 size-4 -translate-y-1/2 text-foreground-muted'
        />
        <Input
          type='search'
          aria-label={t('search')}
          placeholder={t('search')}
          value={query}
          className='pl-8'
          onChange={event => setQuery(event.target.value)}
        />
      </div>
      {visible.length === 0 ? (
        <p className='px-2 py-4 text-sm text-foreground-muted'>{t('noMatch', { query })}</p>
      ) : null}
      {visible.map(({ group, items }) => (
        <section
          key={group}
          aria-label={groupLabel(group)}
          className='grid gap-0.5'
        >
          <h3 className='px-2 pb-1 text-xs font-medium text-foreground-muted'>{groupLabel(group)}</h3>
          <ItemList
            items={items}
            draggable={draggable}
            onAdd={onAdd}
          />
        </section>
      ))}
    </div>
  )
}

/**
 * One group's steps beside the folded strip: drag one onto the canvas or click to add it, without unfolding the
 * library. The flyout hides while a step is dragged so the drop target stays in view.
 */
function GroupFlyout({
  group,
  items,
  onAdd
}: {
  group: StepGroup
  items: StepPaletteItem[]
  onAdd: (choice: string) => void
}) {
  const t = useTranslations('automationSteps.library')
  const groupLabel = useActionGroupLabel()(group)
  const [open, setOpen] = useState(false)
  const [dragging, setDragging] = useState(false)
  const GroupIcon = stepGroupIcons[group]
  return (
    <Popover
      open={open}
      onOpenChange={next => {
        setOpen(next)
        if (!next) setDragging(false)
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          aria-label={t('groupSteps', { group: groupLabel })}
          title={groupLabel}
          className={cn(open && 'bg-control-hover text-foreground')}
        >
          <GroupIcon
            aria-hidden
            className='size-4'
          />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side='right'
        align='start'
        sideOffset={12}
        collisionPadding={8}
        aria-label={t('groupSteps', { group: groupLabel })}
        className={cn(
          'scrollbar-thin max-h-[min(32rem,var(--available-height))] overflow-y-auto p-1.5',
          dragging && 'pointer-events-none opacity-0'
        )}
      >
        <h3 className='px-2 pt-1 pb-1.5 text-xs font-medium text-foreground-muted'>{groupLabel}</h3>
        <ItemList
          items={items}
          draggable
          onAdd={choice => {
            setOpen(false)
            onAdd(choice)
          }}
          onDragStart={() => setDragging(true)}
          onDragEnd={() => {
            setDragging(false)
            setOpen(false)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

/**
 * The steps people can add, grouped like the catalog. On xl it runs the full height on the left of the canvas, or folds
 * into a strip of group icons that each open that group's steps beside it; items drag onto the canvas or add after the
 * selected step on click. Smaller screens open it in a drawer: from a button on the canvas, or on phones from the editor
 * bar that replaces the bottom navigation.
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
  const t = useTranslations('automationSteps.library')
  const open = useWorkflowLibraryOpen()
  const groups = useStepPaletteGroups(commands)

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
          {t('addStep')}
        </Button>
        <ResponsiveDialog
          open={drawerOpen}
          onOpenChange={onDrawerOpenChange}
        >
          <ResponsiveDialogContent
            className='overflow-hidden'
            drawerClassName='max-h-[88dvh]'
            dialogClassName='flex max-h-[min(40rem,calc(100dvh-2rem))] flex-col gap-0 p-0 sm:max-w-md sm:p-0'
          >
            <ResponsiveDialogTitle className='px-4 pt-4 text-base font-medium'>{t('addStep')}</ResponsiveDialogTitle>
            <ResponsiveDialogDescription className='sr-only'>{t('addStepDescription')}</ResponsiveDialogDescription>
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
          </ResponsiveDialogContent>
        </ResponsiveDialog>
      </>
    )
  }

  const position = cn('fixed left-[calc(var(--shell-sidebar-offset)+0.5rem)] z-30', canvasPanelTopClassName)
  if (!open) {
    return (
      <nav
        ref={panelRef}
        aria-label={t('label')}
        className={cn(
          position,
          canvasPanelMaxHeightClassName,
          'scrollbar-thin grid w-12 justify-items-center gap-1 overflow-y-auto rounded-panel bg-surface-navigation p-1.5'
        )}
      >
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          aria-label={t('show')}
          title={t('show')}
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
        {groups.map(({ group, items }) => (
          <GroupFlyout
            key={group}
            group={group}
            items={items}
            onAdd={onAdd}
          />
        ))}
      </nav>
    )
  }
  return (
    <CanvasPanel
      ref={panelRef}
      label={t('label')}
      title={t('title')}
      dismissLabel={t('fold')}
      DismissIcon={IconLayoutSidebarLeftCollapse}
      onDismiss={() => setWorkflowLibraryOpen(false)}
      className={cn(position, fullHeightClassName, 'w-72')}
    >
      <LibraryList
        commands={commands}
        draggable
        stickySearchClassName='sticky top-0 z-10 bg-surface-navigation pb-1'
        onAdd={onAdd}
      />
    </CanvasPanel>
  )
}
