'use client'

import { IconArrowBackUp, IconArrowForwardUp, IconFocusCentered, IconPlus, type Icon } from '@tabler/icons-react'
import { createPortal } from 'react-dom'
import { cn } from '@/lib/utils'
import { useMobileChromeTakeover } from '@/shared/ui/page/use-mobile-chrome-takeover'
import type { useAutomationEditorHistory } from '../../editor/use-automation-editor-history'
import takeover from '@/shared/ui/page/mobile-chrome-takeover.module.css'

export type EditorHistoryControls = Pick<
  ReturnType<typeof useAutomationEditorHistory>,
  'canUndo' | 'canRedo' | 'undo' | 'redo'
>

function BarButton({
  label,
  icon: ItemIcon,
  disabled = false,
  accent = false,
  onClick
}: {
  label: string
  icon: Icon
  disabled?: boolean
  accent?: boolean
  onClick?: () => void
}) {
  return (
    <button
      type='button'
      disabled={disabled}
      className={cn(
        'flex min-w-0 touch-manipulation flex-col items-center justify-center gap-0.5 rounded-control text-xs font-medium transition-colors duration-150 ease-out',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40',
        accent ? 'text-primary' : 'text-foreground-muted active:text-foreground'
      )}
      onClick={onClick}
    >
      <ItemIcon
        aria-hidden
        className='size-5'
      />
      <span className='truncate'>{label}</span>
    </button>
  )
}

/**
 * On phones the workflow editor takes over the bottom navigation with its own tools: add a step, undo, redo and fit
 * the drawing to the screen. Above the mobile layout it renders nothing.
 */
export function WorkflowMobileEditorBar({
  history,
  onAddStep,
  onFit
}: {
  history?: EditorHistoryControls
  onAddStep: () => void
  onFit: () => void
}) {
  const active = useMobileChromeTakeover()
  if (!active) return null
  return createPortal(
    <div
      role='toolbar'
      aria-label='Workflow editor'
      data-mobile-chrome-takeover=''
      data-workflow-mobile-bar=''
      className={cn(takeover.dock, takeover.surface, 'grid gap-1 p-1.5', history ? 'grid-cols-4' : 'grid-cols-2')}
    >
      <BarButton
        label='Add step'
        icon={IconPlus}
        accent
        onClick={onAddStep}
      />
      {history ? (
        <>
          <BarButton
            label='Undo'
            icon={IconArrowBackUp}
            disabled={!history.canUndo}
            onClick={history.undo}
          />
          <BarButton
            label='Redo'
            icon={IconArrowForwardUp}
            disabled={!history.canRedo}
            onClick={history.redo}
          />
        </>
      ) : null}
      <BarButton
        label='Fit'
        icon={IconFocusCentered}
        onClick={onFit}
      />
    </div>,
    document.body
  )
}
