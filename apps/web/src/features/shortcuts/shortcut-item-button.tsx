'use client'

import { useRef, type RefObject } from 'react'
import {
  IconCheck,
  IconDotsVertical,
  IconPencil,
  IconPlayerPlayFilled,
  IconSquare,
  IconSquareCheck,
  IconTrash
} from '@tabler/icons-react'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@/components/ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { RowActionButton } from '@/components/ui/row-actions'
import { focusRingClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'

export interface ShortcutItemActions {
  selected: boolean
  selecting: boolean
  onToggle: () => void
  onEdit: (trigger: HTMLButtonElement) => void
  onRemove: (trigger: HTMLButtonElement) => void
}

export function ShortcutItemButton({
  buttonRef,
  name,
  summary,
  busy,
  revoked,
  selected,
  selecting,
  onToggle,
  onEdit,
  onRemove,
  onRun
}: ShortcutItemActions & {
  buttonRef: RefObject<HTMLButtonElement | null>
  name: string
  summary: string
  busy: boolean
  revoked: boolean
  onRun: () => void
}) {
  const menuButton = useRef<HTMLButtonElement>(null)
  const menuLabel = `Actions for ${name}`
  const pointerType = useRef('')
  const held = useRef(false)
  const selectionIcon = selected ? IconCheck : IconSquare
  const Icon = selecting ? selectionIcon : IconPlayerPlayFilled
  const menuItems = (trigger: RefObject<HTMLButtonElement | null>) => (
    <>
      <ContextMenuItem
        disabled={revoked}
        onSelect={onRun}
      >
        <IconPlayerPlayFilled aria-hidden />
        Run
      </ContextMenuItem>
      <ContextMenuItem onSelect={() => trigger.current && onEdit(trigger.current)}>
        <IconPencil aria-hidden />
        Edit
      </ContextMenuItem>
      <ContextMenuItem onSelect={onToggle}>
        <IconSquareCheck aria-hidden />
        Select
      </ContextMenuItem>
      <ContextMenuItem
        variant='danger'
        onSelect={() => trigger.current && onRemove(trigger.current)}
      >
        <IconTrash aria-hidden />
        Remove
      </ContextMenuItem>
    </>
  )
  return (
    <div className='group/shortcut relative'>
      <ContextMenu
        disabled={busy}
        onOpenChange={(open, details) => {
          if (!open) return
          if (details.event.type.startsWith('touch') || pointerType.current === 'touch') {
            // A phone can send both a native contextmenu and the primitive's long press.
            details.cancel()
            if (!held.current) onToggle()
            held.current = true
          } else if (selecting) {
            details.cancel()
          }
        }}
      >
        <ContextMenuTrigger asChild>
          <button
            ref={buttonRef}
            type='button'
            className={cn(
              focusRingClassName,
              'flex min-h-14 w-full min-w-0 select-none items-center gap-3 rounded-control py-2 ps-1.5 pe-11 text-start hover:bg-control-hover disabled:cursor-default',
              selected && 'bg-accent hover:bg-accent'
            )}
            disabled={busy}
            aria-disabled={(!selecting && revoked) || undefined}
            aria-pressed={selecting ? selected : undefined}
            aria-label={selecting ? `Select ${name}` : `Run ${name}. ${summary}`}
            onPointerDown={event => {
              pointerType.current = event.pointerType
              held.current = false
            }}
            onKeyDown={() => {
              pointerType.current = ''
              held.current = false
            }}
            onClick={() => {
              if (held.current) {
                held.current = false
                return
              }
              if (selecting) onToggle()
              else if (!revoked) onRun()
            }}
          >
            <span
              className={cn(
                'pointer-events-none grid size-8 shrink-0 place-items-center rounded-control',
                selected ? 'bg-primary text-primary-foreground' : 'bg-accent text-accent-foreground'
              )}
            >
              <Icon
                aria-hidden
                className='size-4'
              />
            </span>
            <span className='pointer-events-none grid min-w-0 gap-0.5'>
              <span className='text-sm font-medium leading-5 [overflow-wrap:anywhere]'>{name}</span>
              <span className='text-xs leading-4 text-foreground-muted [overflow-wrap:anywhere]'>{summary}</span>
            </span>
          </button>
        </ContextMenuTrigger>
        <ContextMenuContent
          aria-label={menuLabel}
          finalFocus={buttonRef}
        >
          {menuItems(buttonRef)}
        </ContextMenuContent>
      </ContextMenu>
      {!selecting && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <RowActionButton
              ref={menuButton}
              disabled={busy}
              label={menuLabel}
              className='pointer-events-none absolute end-0 top-1/2 -translate-y-1/2 text-foreground-muted opacity-0 group-hover/shortcut:pointer-events-auto group-hover/shortcut:opacity-100 group-has-[:focus-visible]/shortcut:pointer-events-auto group-has-[:focus-visible]/shortcut:opacity-100 aria-expanded:pointer-events-auto aria-expanded:opacity-100 motion-reduce:transition-none'
            >
              <IconDotsVertical aria-hidden />
            </RowActionButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align='end'
            aria-label={menuLabel}
            finalFocus={() => menuButton.current ?? buttonRef.current}
          >
            {menuItems(menuButton)}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  )
}
