'use client'

import { useRef, type ReactNode, type RefObject } from 'react'
import {
  IconAppWindow,
  IconCheck,
  IconDots,
  IconPencil,
  IconPlayerPlayFilled,
  IconSquare,
  IconSquareCheck,
  IconTrash
} from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger
} from '@/components/ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { RowActionButton } from '@/components/ui/row-actions'
import { focusRingClassName } from '@/components/ui/surface'
import { cn } from '@/lib/utils'
import type { Route } from 'next'

export interface ShortcutItemActions {
  selected: boolean
  selecting: boolean
  onToggle: () => void
  onEdit: (trigger: HTMLElement) => void
  onRemove: (trigger: HTMLElement) => void
}

export function ShortcutItemButton({
  buttonRef,
  href,
  current = false,
  artwork,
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
  href?: Route
  artwork?: ReactNode
  current?: boolean
  buttonRef: RefObject<HTMLButtonElement | null>
  name: string
  summary: string
  busy: boolean
  revoked: boolean
  onRun: () => void
}) {
  const t = useTranslations('shortcuts.item')
  const linkRef = useRef<HTMLAnchorElement>(null)
  const rowRef: RefObject<HTMLElement | null> = href && !selecting ? linkRef : buttonRef
  const menuButton = useRef<HTMLButtonElement>(null)
  const menuLabel = t('actionsFor', { name })
  const pointerType = useRef('')
  const held = useRef(false)
  const selectionIcon = selected ? IconCheck : IconSquare
  const actionIcon = href ? IconAppWindow : IconPlayerPlayFilled
  const Icon = selecting ? selectionIcon : actionIcon
  const menuItems = (trigger: RefObject<HTMLElement | null>) => (
    <>
      <ContextMenuItem
        disabled={revoked}
        onSelect={onRun}
      >
        {href ? <IconAppWindow aria-hidden /> : <IconPlayerPlayFilled aria-hidden />}
        {href ? t('open') : t('run')}
      </ContextMenuItem>
      <ContextMenuItem onSelect={() => trigger.current && onEdit(trigger.current)}>
        <IconPencil aria-hidden />
        {t('edit')}
      </ContextMenuItem>
      <ContextMenuItem onSelect={onToggle}>
        <IconSquareCheck aria-hidden />
        {t('select')}
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem
        variant='danger'
        onSelect={() => trigger.current && onRemove(trigger.current)}
      >
        <IconTrash aria-hidden />
        {t('remove')}
      </ContextMenuItem>
    </>
  )
  const content = (
    <>
      <span
        className={cn(
          'pointer-events-none grid size-6 shrink-0 place-items-center rounded-full',
          selected ? 'bg-primary text-primary-foreground' : 'text-foreground-muted',
          current && !selecting && 'text-primary'
        )}
      >
        {(!selecting && artwork) || (
          <Icon
            aria-hidden
            className='size-4'
          />
        )}
      </span>
      <span className='pointer-events-none grid min-w-0 gap-0.5'>
        <span className='truncate text-sm font-medium leading-5'>{name}</span>
        <span className='text-xs leading-4 text-foreground-muted [overflow-wrap:anywhere]'>{summary}</span>
      </span>
    </>
  )
  const rowClassName = cn(
    focusRingClassName,
    'flex min-h-11 w-full min-w-0 select-none items-center gap-2 rounded-control py-1.5 ps-2 pe-11 text-start transition-colors hover:bg-surface-band/70 disabled:cursor-default',
    current && !selecting && 'bg-surface-band',
    selected && 'bg-accent hover:bg-accent'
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
          {href && !selecting ? (
            <Link
              ref={linkRef}
              href={href}
              aria-current={current ? 'page' : undefined}
              className={rowClassName}
              title={name}
              aria-label={t('openNamed', { name, summary })}
              onPointerDown={event => {
                pointerType.current = event.pointerType
                held.current = false
              }}
              onKeyDown={() => {
                pointerType.current = ''
                held.current = false
              }}
              onClick={event => {
                if (held.current) {
                  event.preventDefault()
                  held.current = false
                }
              }}
            >
              {content}
            </Link>
          ) : (
            <button
              ref={buttonRef}
              type='button'
              className={rowClassName}
              title={name}
              disabled={busy}
              aria-disabled={(!selecting && revoked) || undefined}
              aria-pressed={selecting ? selected : undefined}
              aria-label={selecting ? t('selectNamed', { name }) : t('runNamed', { name, summary })}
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
              {content}
            </button>
          )}
        </ContextMenuTrigger>
        <ContextMenuContent
          aria-label={menuLabel}
          finalFocus={() => rowRef.current}
        >
          {menuItems(rowRef)}
        </ContextMenuContent>
      </ContextMenu>
      {!selecting && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <RowActionButton
              ref={menuButton}
              disabled={busy}
              label={menuLabel}
              className='pointer-events-none absolute end-0.5 top-1/2 -translate-y-1/2 text-foreground-muted opacity-0 group-hover/shortcut:pointer-events-auto group-hover/shortcut:opacity-100 group-has-[:focus-visible]/shortcut:pointer-events-auto group-has-[:focus-visible]/shortcut:opacity-100 aria-expanded:pointer-events-auto aria-expanded:opacity-100 touch:pointer-events-auto touch:opacity-100 motion-reduce:transition-none'
            >
              <IconDots aria-hidden />
            </RowActionButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align='end'
            aria-label={menuLabel}
            finalFocus={() => menuButton.current ?? rowRef.current}
          >
            {menuItems(menuButton)}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  )
}
