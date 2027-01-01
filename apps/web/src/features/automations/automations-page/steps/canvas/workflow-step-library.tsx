'use client'

import { useMemo, useState, type ReactNode } from 'react'
import {
  IconLayoutSidebarLeftCollapse,
  IconLayoutSidebarLeftExpand,
  IconPlus,
  IconSearch,
  IconTools
} from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ResponsiveDialog } from '@/components/ui/responsive-dialog'
import { useActionGroupLabel } from '@/i18n/catalog'
import { cn } from '@/lib/utils'
import { groupedEntries, useRecentSteps, useStepEntries } from '../catalog/step-entries'
import { stepGroupIcons } from '../catalog/step-groups'
import { AreaList, GroupSection } from '../catalog/step-lists'
import { StepPicker } from '../catalog/step-picker'
import { StepPickerDialogContent } from '../catalog/step-picker-dialog'
import { canvasPanelTopClassName, CanvasPanel, canvasPanelMaxHeightClassName } from './canvas-panel'
import { setWorkflowLibraryOpen, useWorkflowLibraryOpen } from './use-workflow-library-open'
import type { StepRowActions } from '../catalog/step-row'
import type { WorkflowCommand } from '@/shared/contracts/workflow-steps'
import type { Icon } from '@tabler/icons-react'

/** The full height under the toolbar, so the library reads as a sidebar of the canvas rather than a card on it. */
const fullHeightClassName = 'h-[calc(100dvh-var(--workflow-toolbar-height)-1rem)]'

/**
 * Steps beside the folded strip: drag one onto the canvas or click to add it, without unfolding the library. The flyout
 * hides while a step is dragged so the drop target stays in view.
 */
function Flyout({
  label,
  Icon: FlyoutIcon,
  className,
  onAdd,
  children
}: {
  label: string
  Icon: Icon
  className?: string
  onAdd: (choice: string) => void
  children: (actions: StepRowActions) => ReactNode
}) {
  const [open, setOpen] = useState(false)
  const [dragging, setDragging] = useState(false)
  const { remember } = useRecentSteps()
  const close = () => {
    setOpen(false)
    setDragging(false)
  }
  const actions: StepRowActions = {
    onPick: choice => {
      close()
      remember(choice)
      onAdd(choice)
    },
    drag: {
      onStart: () => setDragging(true),
      onEnd: (choice, dropped) => {
        close()
        if (dropped) remember(choice)
      }
    }
  }
  return (
    <Popover
      open={open}
      onOpenChange={next => (next ? setOpen(true) : close())}
    >
      <PopoverTrigger asChild>
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          aria-label={label}
          title={label}
          className={cn(open && 'bg-control-hover text-foreground')}
        >
          <FlyoutIcon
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
        aria-label={label}
        className={cn(
          'scrollbar-thin max-h-[min(36rem,var(--available-height))] w-80 overflow-y-auto p-1.5',
          className,
          dragging && 'pointer-events-none opacity-0'
        )}
      >
        {children(actions)}
      </PopoverContent>
    </Popover>
  )
}

/** The library folded into a strip: the search, a button for each group, and one for what Rebroid manages. */
function FoldedLibrary({
  commands,
  panelRef,
  className,
  onAdd
}: {
  commands: readonly WorkflowCommand[]
  panelRef?: (element: HTMLElement | null) => void
  className: string
  onAdd: (choice: string) => void
}) {
  const t = useTranslations('automationSteps.library')
  const picker = useTranslations('managementSteps.picker')
  const groupLabel = useActionGroupLabel()
  const entries = useStepEntries(commands, true)
  const { groups, areas } = useMemo(() => groupedEntries(entries), [entries])
  return (
    <nav
      ref={panelRef}
      aria-label={t('label')}
      className={cn(
        className,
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
      <Flyout
        label={picker('search')}
        Icon={IconSearch}
        className='flex h-[min(36rem,var(--available-height))] w-96 flex-col overflow-hidden p-0'
        onAdd={onAdd}
      >
        {actions => (
          <StepPicker
            commands={commands}
            placement=''
            layout='popover'
            onPick={actions.onPick}
          />
        )}
      </Flyout>
      {groups.map(({ group, entries: own }) => (
        <Flyout
          key={group}
          label={picker('groupSteps', { group: groupLabel(group) })}
          Icon={stepGroupIcons[group]}
          onAdd={onAdd}
        >
          {actions => (
            <GroupSection
              group={group}
              entries={own}
              actions={actions}
              clamped={false}
            />
          )}
        </Flyout>
      ))}
      {areas.length > 0 ? (
        <Flyout
          label={picker('groupSteps', { group: picker('manage') })}
          Icon={IconTools}
          className='w-96'
          onAdd={onAdd}
        >
          {actions => (
            <AreaList
              areas={areas}
              actions={actions}
              clamped={false}
            />
          )}
        </Flyout>
      ) : null}
    </nav>
  )
}

/**
 * The steps people can add. On xl it runs the full height on the left of the canvas, or folds into a strip of icons
 * that each open their steps beside it; steps drag onto the canvas or add after the selected step on click. Smaller
 * screens open it in a drawer: from a button on the canvas, or on phones from the editor bar that replaces the bottom
 * navigation.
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
  commands: readonly WorkflowCommand[]
  panelRef?: (element: HTMLElement | null) => void
  drawerOpen: boolean
  onDrawerOpenChange: (open: boolean) => void
  onAdd: (choice: string) => void
}) {
  const t = useTranslations('automationSteps.library')
  const open = useWorkflowLibraryOpen()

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
          <StepPickerDialogContent
            title={t('addStep')}
            description={t('addStepDescription')}
            commands={commands}
            placement=''
            onPick={choice => {
              onDrawerOpenChange(false)
              onAdd(choice)
            }}
          />
        </ResponsiveDialog>
      </>
    )
  }

  const position = cn('fixed left-[calc(var(--shell-sidebar-offset)+0.5rem)] z-30', canvasPanelTopClassName)
  if (!open) {
    return (
      <FoldedLibrary
        commands={commands}
        panelRef={panelRef}
        className={position}
        onAdd={onAdd}
      />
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
      bodyClassName='flex flex-col overflow-y-hidden'
    >
      <StepPicker
        commands={commands}
        placement=''
        layout='panel'
        onPick={onAdd}
      />
    </CanvasPanel>
  )
}
